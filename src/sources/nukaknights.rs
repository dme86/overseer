use std::collections::{BTreeMap, HashMap};

use anyhow::{bail, Context, Result};
use chrono::{DateTime, Datelike, Duration, TimeZone, Timelike, Utc, Weekday};
use regex::Regex;
use scraper::{Html, Selector};
use url::Url;

use crate::config::LocaleConfig;
use crate::http::HttpClient;
use crate::model::{
    Challenge, ChallengeTip, ChallengesFeed, DailyOpsFeed, Event, EventsFeed, MinervaFeed, MinervaItem,
    MinervaSale, NukaHomeFeed, NukeCodesFeed, SeasonFeed, SourceRef,
};
use crate::timeparse::{
    local_to_utc, month_number, parse_nuka_moment, parse_nuka_range, to_local_string,
};
use crate::util::{flatten_text, normalize_ws};

pub fn fetch_minerva(
    client: &HttpClient,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
    home_html: &str,
) -> Result<MinervaFeed> {
    let schedule_html = client.get_text(locale.nuka_minerva_url)?;
    let schedule_doc = Html::parse_document(&schedule_html);
    let mut schedule = parse_minerva_schedule(&schedule_doc, locale, now)?;

    if schedule.is_empty() {
        bail!("Nuka Knights parser returned no Minerva schedule; refusing to overwrite good data");
    }

    let home_doc = Html::parse_document(home_html);
    let inventory = parse_minerva_inventory(&home_doc, locale);

    for sale in &mut schedule {
        if let Some(items) = inventory.get(&sale.list) {
            sale.items = items.clone();
            sale.inventory_complete = !sale.items.is_empty();
        }
    }

    schedule.sort_by_key(|sale| sale.starts_at);
    let current = schedule
        .iter()
        .find(|sale| sale.starts_at <= now && now < sale.ends_at)
        .cloned();
    let next = schedule.iter().find(|sale| sale.starts_at > now).cloned();

    Ok(MinervaFeed {
        source: SourceRef {
            provider: "Nuka Knights".to_string(),
            url: locale.nuka_minerva_url.to_string(),
        },
        current,
        next,
        schedule,
    })
}

pub fn fetch_home(
    client: &HttpClient,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
) -> Result<NukaHomeFeed> {
    let html = client.get_text(locale.nuka_home_url)?;
    let document = Html::parse_document(&html);
    let source = SourceRef {
        provider: "Nuka Knights".to_string(),
        url: locale.nuka_home_url.to_string(),
    };

    let daily_ops = parse_daily_ops(&document, locale, now, source.clone())?;
    let daily_challenges = optional_challenge_feed(
        parse_challenges(
            &document,
            ".mod_fallout76challenges_daily",
            locale,
            now,
            source.clone(),
            daily_ops.period_start,
            daily_ops.reset_at,
        ),
        locale.code,
        "daily",
    );
    let (week_start, week_end) = challenge_week(daily_ops.period_start)?;
    let weekly_challenges = optional_challenge_feed(
        parse_challenges(
            &document,
            ".mod_fallout76challenges_weekly",
            locale,
            now,
            source.clone(),
            week_start,
            week_end,
        ),
        locale.code,
        "weekly",
    );
    let nuke_codes = parse_nuke_codes(&document, locale, now, source.clone())?;
    let season = parse_season(&document, locale, now, source)?;

    Ok(NukaHomeFeed {
        html,
        daily_challenges,
        weekly_challenges,
        daily_ops,
        nuke_codes,
        season,
    })
}

fn optional_challenge_feed(
    result: Result<ChallengesFeed>,
    locale: &str,
    period: &str,
) -> Option<ChallengesFeed> {
    match result {
        Ok(feed) => Some(feed),
        Err(error) => {
            eprintln!(
                "warning: could not parse {locale} {period} challenges; keeping existing data: {error:#}"
            );
            None
        }
    }
}

fn parse_challenges(
    document: &Html,
    root_selector: &str,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
    source: SourceRef,
    period_start: DateTime<Utc>,
    reset_at: DateTime<Utc>,
) -> Result<ChallengesFeed> {
    let heading_needles: &[&str] = if root_selector.contains("daily") {
        &["daily challenges", "tages challenges"]
    } else {
        &["weekly challenges", "wochen challenges"]
    };
    let root_selector = Selector::parse(root_selector).expect("valid selector");
    let item_selector = Selector::parse("li.list-group-item").expect("valid selector");
    let name_selector = Selector::parse(".col-9").expect("valid selector");
    let reward_selector = Selector::parse(".badge-secondary").expect("valid selector");
    let target_re = Regex::new(r"\(\s*([0-9][0-9.,]*)\s*\)\s*$")?;
    let rank_re = Regex::new(r"^\d+\S*\s+")?;
    let number_re = Regex::new(r"[0-9][0-9.,]*")?;
    let root = document
        .select(&root_selector)
        .next()
        .or_else(|| find_challenge_root_by_heading(document, heading_needles, &item_selector))
        .context("find challenge section")?;
    let mut challenges = Vec::new();

    for item in root.select(&item_selector) {
        let Some(name_element) = item.select(&name_selector).next() else {
            continue;
        };
        let mut pieces = Vec::new();
        for text in name_element.text() {
            let text = normalize_ws(text);
            if text.eq_ignore_ascii_case("tips") || text.eq_ignore_ascii_case("tipps") {
                break;
            }
            if !text.is_empty() {
                pieces.push(text);
            }
        }
        let raw_name = normalize_ws(&pieces.join(" "));
        let target = target_re
            .captures(&raw_name)
            .and_then(|caps| caps[1].replace([',', '.'], "").parse::<u32>().ok());
        let without_target = target_re.replace(&raw_name, "");
        let name = normalize_ws(&rank_re.replace(&without_target, ""));
        let score_reward = item
            .select(&reward_selector)
            .next()
            .map(|element| normalize_ws(&element.text().collect::<Vec<_>>().join(" ")))
            .and_then(|text| {
                number_re
                    .find(&text)
                    .map(|value| value.as_str().to_string())
            })
            .and_then(|value| value.replace([',', '.'], "").parse::<u32>().ok());

        if !name.is_empty() {
            if let Some(score_reward) = score_reward {
                challenges.push(Challenge {
                    name,
                    target,
                    score_reward,
                    tips: parse_challenge_tips(&name_element, locale),
                });
            }
        }
    }

    if challenges.is_empty() {
        bail!("Nuka Knights parser returned no challenges for {root_selector:?}; refusing to overwrite good data");
    }

    Ok(ChallengesFeed {
        schema_version: 1,
        generated_at: now,
        locale: locale.code.to_string(),
        timezone: locale.timezone.name().to_string(),
        source,
        period_start,
        period_start_local: to_local_string(period_start, locale.timezone),
        reset_at,
        reset_at_local: to_local_string(reset_at, locale.timezone),
        challenges,
    })
}

// Only use guide links from the challenge's own modal. The surrounding
// markup also contains share, login, comment and image links.
fn parse_challenge_tips(
    name_element: &scraper::ElementRef<'_>,
    locale: &LocaleConfig,
) -> Vec<ChallengeTip> {
    let selector = Selector::parse(".modal-body article h3 a[href]").expect("valid selector");
    let Ok(base) = Url::parse(locale.nuka_home_url) else {
        return Vec::new();
    };
    let mut tips: Vec<ChallengeTip> = Vec::new();
    for anchor in name_element.select(&selector) {
        let Some(href) = anchor.value().attr("href") else {
            continue;
        };
        let Ok(mut url) = base.join(href) else {
            continue;
        };
        if url.scheme() != "https"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || !matches!(url.host_str(), Some("nukaknights.com" | "www.nukaknights.com"))
            || !(url.path().starts_with("/articles/") || url.path().starts_with("/blog/"))
        {
            continue;
        }
        let title = normalize_ws(&anchor.text().collect::<Vec<_>>().join(" "));
        url.set_fragment(None);
        url.set_query(None);
        let url = url.to_string();
        if !title.is_empty() && !tips.iter().any(|tip| tip.url == url) {
            tips.push(ChallengeTip { title, url });
        }
    }
    tips
}

fn find_challenge_root_by_heading<'a>(
    document: &'a Html,
    heading_needles: &[&str],
    item_selector: &Selector,
) -> Option<scraper::ElementRef<'a>> {
    let heading_selector = Selector::parse("h1, h2, h3, h4, h5, h6").expect("valid selector");

    for heading in document.select(&heading_selector) {
        let text = normalize_ws(&heading.text().collect::<Vec<_>>().join(" ")).to_lowercase();
        if !heading_needles.iter().any(|needle| text.contains(needle)) {
            continue;
        }

        for ancestor in heading.ancestors().skip(1) {
            let Some(element) = scraper::ElementRef::wrap(ancestor) else {
                continue;
            };
            if element.select(item_selector).next().is_some() {
                return Some(element);
            }
        }
    }

    None
}

fn parse_daily_ops(
    document: &Html,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
    source: SourceRef,
) -> Result<DailyOpsFeed> {
    let root_selector = Selector::parse(".mod_dailyops_widget").expect("valid selector");
    let root = document
        .select(&root_selector)
        .next()
        .context("find Daily Ops widget")?;
    let small_selector = Selector::parse("h4 + small").expect("valid selector");
    let type_selector = Selector::parse(".dailyopstype .col-12").expect("valid selector");
    let columns_selector = Selector::parse(".row.p-2 > .col-6").expect("valid selector");
    let date_text = root
        .select(&small_selector)
        .next()
        .map(|element| normalize_ws(&element.text().collect::<Vec<_>>().join(" ")))
        .context("find Daily Ops period")?;
    let period_start = parse_numeric_local_datetime(&date_text, locale.timezone)
        .context("parse Daily Ops period")?;
    let reset_at = add_local_days(period_start, locale.timezone, 1)?;
    let type_values: Vec<String> = root
        .select(&type_selector)
        .map(|element| normalize_ws(&element.text().collect::<Vec<_>>().join(" ")))
        .filter(|value| !value.is_empty())
        .collect();
    let columns: Vec<String> = root
        .select(&columns_selector)
        .map(|element| normalize_ws(&element.text().collect::<Vec<_>>().join(" ")))
        .filter(|value| !value.is_empty())
        .collect();

    if type_values.len() < 2 || columns.len() < 4 {
        bail!("Nuka Knights parser returned incomplete Daily Ops; refusing to overwrite good data");
    }

    Ok(DailyOpsFeed {
        schema_version: 1,
        generated_at: now,
        locale: locale.code.to_string(),
        timezone: locale.timezone.name().to_string(),
        source,
        mode: type_values[0].clone(),
        location: columns[2].clone(),
        enemies: columns[3].clone(),
        mutations: vec![type_values[1].clone(), columns[1].clone()],
        period_start,
        period_start_local: to_local_string(period_start, locale.timezone),
        reset_at,
        reset_at_local: to_local_string(reset_at, locale.timezone),
    })
}

fn parse_nuke_codes(
    document: &Html,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
    source: SourceRef,
) -> Result<NukeCodesFeed> {
    let row_selector =
        Selector::parse(".nuke-codes .row.d-none.d-md-flex").expect("valid selector");
    let cell_selector = Selector::parse(":scope > div").expect("valid selector");
    let row = document
        .select(&row_selector)
        .next()
        .context("find nuke codes")?;
    let cells: Vec<String> = row
        .select(&cell_selector)
        .map(|element| normalize_ws(&element.text().collect::<Vec<_>>().join(" ")))
        .collect();
    if cells.len() < 4 {
        bail!(
            "Nuka Knights parser returned incomplete nuke codes; refusing to overwrite good data"
        );
    }
    let code = |value: &str| -> Result<String> {
        Regex::new(r"\b([0-9]{8})\b")?
            .captures(value)
            .map(|caps| caps[1].to_string())
            .context("parse nuke code")
    };
    let (valid_from, resets_at) = parse_nuke_period(&cells[0], locale)?;

    Ok(NukeCodesFeed {
        schema_version: 1,
        generated_at: now,
        locale: locale.code.to_string(),
        timezone: locale.timezone.name().to_string(),
        source,
        alpha: code(&cells[1])?,
        bravo: code(&cells[2])?,
        charlie: code(&cells[3])?,
        valid_from,
        valid_from_local: to_local_string(valid_from, locale.timezone),
        resets_at,
        resets_at_local: to_local_string(resets_at, locale.timezone),
    })
}

fn parse_season(
    document: &Html,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
    source: SourceRef,
) -> Result<SeasonFeed> {
    let root_selector = Selector::parse(".season_desc").expect("valid selector");
    let button_selector = Selector::parse("button[data-content]").expect("valid selector");
    let root = document
        .select(&root_selector)
        .next()
        .context("find season widget")?;
    let visible = normalize_ws(&root.text().collect::<Vec<_>>().join(" "));
    let season_re = Regex::new(r#"(?i)(?:Season|Saison)\s+(\d+)\s*:\s*[\"']([^\"']+)[\"']"#)?;
    let season_caps = season_re.captures(&visible).context("parse season name")?;
    let remaining_re = Regex::new(r"(?i)(?:Still|Noch)\s+(\d+)\s*/\s*(\d+)\s+(?:Days Left|Tage)")?;
    let remaining = remaining_re.captures(&visible);
    let content = root
        .select(&button_selector)
        .next()
        .and_then(|button| button.value().attr("data-content"))
        .unwrap_or_default();
    let starts_at = parse_labeled_datetime(content, &["Start"], locale.timezone);
    let ends_at = parse_labeled_datetime(content, &["End", "Ende"], locale.timezone);
    let lower = content.to_lowercase();

    Ok(SeasonFeed {
        schema_version: 1,
        generated_at: now,
        locale: locale.code.to_string(),
        timezone: locale.timezone.name().to_string(),
        source,
        season_number: season_caps[1].parse()?,
        season_name: season_caps[2].to_string(),
        starts_at,
        starts_at_local: starts_at.map(|value| to_local_string(value, locale.timezone)),
        ends_at,
        ends_at_local: ends_at.map(|value| to_local_string(value, locale.timezone)),
        end_estimated: lower.contains("estimated") || lower.contains("schätzung"),
        remaining_days: remaining
            .as_ref()
            .and_then(|caps| caps[1].parse::<u32>().ok()),
        total_days: remaining.and_then(|caps| caps[2].parse::<u32>().ok()),
    })
}

fn parse_numeric_local_datetime(text: &str, timezone: chrono_tz::Tz) -> Option<DateTime<Utc>> {
    let re = Regex::new(r"(\d{1,2})\.(\d{1,2})\.(\d{4})\s*\((\d{1,2}):(\d{2})\)").ok()?;
    let caps = re.captures(text)?;
    local_to_utc(
        timezone,
        caps[3].parse().ok()?,
        caps[2].parse().ok()?,
        caps[1].parse().ok()?,
        caps[4].parse().ok()?,
        caps[5].parse().ok()?,
    )
}

fn parse_labeled_datetime(
    text: &str,
    labels: &[&str],
    timezone: chrono_tz::Tz,
) -> Option<DateTime<Utc>> {
    for label in labels {
        let de = Regex::new(&format!(
            r"(?i){}:\s*(\d{{1,2}})\.(\d{{1,2}})\.(\d{{4}})\s+(\d{{1,2}}):(\d{{2}})",
            regex::escape(label)
        ))
        .ok()?;
        if let Some(caps) = de.captures(text) {
            return local_to_utc(
                timezone,
                caps[3].parse().ok()?,
                caps[2].parse().ok()?,
                caps[1].parse().ok()?,
                caps[4].parse().ok()?,
                caps[5].parse().ok()?,
            );
        }
        let en = Regex::new(&format!(
            r"(?i){}:\s*(\d{{1,2}})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{{4}})\s+(\d{{1,2}}):(\d{{2}})",
            regex::escape(label)
        ))
        .ok()?;
        if let Some(caps) = en.captures(text) {
            return local_to_utc(
                timezone,
                caps[3].parse().ok()?,
                month_number(&caps[2])?,
                caps[1].parse().ok()?,
                caps[4].parse().ok()?,
                caps[5].parse().ok()?,
            );
        }
    }
    None
}

fn parse_nuke_period(text: &str, locale: &LocaleConfig) -> Result<(DateTime<Utc>, DateTime<Utc>)> {
    if locale.code == "de-DE" {
        let re = Regex::new(
            r"(\d{1,2})\.(\d{1,2})\.-(\d{1,2})\.(\d{1,2})\.(\d{4})\s*\((\d{1,2}):(\d{2})\)",
        )?;
        let caps = re.captures(text).context("parse German nuke-code period")?;
        let year: i32 = caps[5].parse()?;
        let end_month: u32 = caps[4].parse()?;
        let start_month: u32 = caps[2].parse()?;
        let start_year = if start_month > end_month {
            year - 1
        } else {
            year
        };
        let start = local_to_utc(
            locale.timezone,
            start_year,
            start_month,
            caps[1].parse()?,
            caps[6].parse()?,
            caps[7].parse()?,
        )
        .context("invalid nuke-code start")?;
        let end = local_to_utc(
            locale.timezone,
            year,
            end_month,
            caps[3].parse()?,
            caps[6].parse()?,
            caps[7].parse()?,
        )
        .context("invalid nuke-code reset")?;
        return Ok((start, end));
    }

    let re = Regex::new(
        r"(?i)(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s*-(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})\s*\((\d{1,2}):(\d{2})\)",
    )?;
    let caps = re
        .captures(text)
        .context("parse English nuke-code period")?;
    let year: i32 = caps[5].parse()?;
    let start_month = month_number(&caps[2]).context("invalid start month")?;
    let end_month = month_number(&caps[4]).context("invalid end month")?;
    let start_year = if start_month > end_month {
        year - 1
    } else {
        year
    };
    let start = local_to_utc(
        locale.timezone,
        start_year,
        start_month,
        caps[1].parse()?,
        caps[6].parse()?,
        caps[7].parse()?,
    )
    .context("invalid nuke-code start")?;
    let end = local_to_utc(
        locale.timezone,
        year,
        end_month,
        caps[3].parse()?,
        caps[6].parse()?,
        caps[7].parse()?,
    )
    .context("invalid nuke-code reset")?;
    Ok((start, end))
}

fn add_local_days(
    value: DateTime<Utc>,
    timezone: chrono_tz::Tz,
    days: i64,
) -> Result<DateTime<Utc>> {
    let local = value.with_timezone(&timezone);
    let date = local.date_naive() + Duration::days(days);
    timezone
        .with_ymd_and_hms(
            date.year(),
            date.month(),
            date.day(),
            local.hour(),
            local.minute(),
            0,
        )
        .single()
        .map(|value| value.with_timezone(&Utc))
        .context("invalid local reset time")
}

fn challenge_week(daily_start: DateTime<Utc>) -> Result<(DateTime<Utc>, DateTime<Utc>)> {
    let timezone = chrono_tz::America::New_York;
    let local = daily_start.with_timezone(&timezone);
    let days_since_tuesday = match local.weekday() {
        Weekday::Mon => 6,
        day => day.num_days_from_monday() - Weekday::Tue.num_days_from_monday(),
    };
    let date = local.date_naive() - Duration::days(days_since_tuesday.into());
    let start = timezone
        .with_ymd_and_hms(date.year(), date.month(), date.day(), 12, 0, 0)
        .single()
        .map(|value| value.with_timezone(&Utc))
        .context("invalid weekly challenge start")?;
    let end = add_local_days(start, timezone, 7)?;
    Ok((start, end))
}

fn parse_minerva_schedule(
    document: &Html,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
) -> Result<Vec<MinervaSale>> {
    let lines = flatten_text(document);
    let list_re = Regex::new(r"(?i)\b(?:List|Liste)\s*(\d+)\b")?;
    let mut dedupe: BTreeMap<(u32, DateTime<Utc>), MinervaSale> = BTreeMap::new();
    let headings: Vec<(usize, u32, bool)> = lines
        .iter()
        .enumerate()
        .filter_map(|(index, line)| {
            let lower = line.to_lowercase();
            if !lower.contains("minerva") {
                return None;
            }
            let list = list_re.captures(line)?[1].parse::<u32>().ok()?;
            let big_sale = lower.contains("big sale") || lower.contains("sonderangebote");
            Some((index, list, big_sale))
        })
        .collect();

    for (heading_index, (section_start, list, big_sale)) in headings.iter().enumerate() {
        let section_end = headings
            .get(heading_index + 1)
            .map(|(index, _, _)| *index)
            .unwrap_or(lines.len());
        let section = &lines[*section_start..section_end];
        let location = section
            .iter()
            .find_map(|candidate| {
                candidate
                    .strip_prefix("Location:")
                    .or_else(|| candidate.strip_prefix("Ort:"))
                    .map(normalize_ws)
            })
            .unwrap_or_default();
        let range = section
            .iter()
            .find_map(|candidate| parse_nuka_range(candidate, locale.code, locale.timezone));

        let Some((starts_at, ends_at)) = range else {
            continue;
        };
        if location.is_empty() {
            continue;
        }

        if !minerva_duration_is_expected(starts_at, ends_at, *big_sale, locale.timezone) {
            let expected_days = if *big_sale { 4 } else { 2 };
            eprintln!(
                "warning: Minerva List {list} spans an unexpected number of days (expected about {expected_days}); keeping heading-derived sale type"
            );
        }

        dedupe
            .entry((*list, starts_at))
            .or_insert_with(|| MinervaSale {
                list: *list,
                big_sale: *big_sale,
                location,
                starts_at,
                ends_at,
                starts_at_local: to_local_string(starts_at, locale.timezone),
                ends_at_local: to_local_string(ends_at, locale.timezone),
                active: starts_at <= now && now < ends_at,
                inventory_complete: false,
                items: Vec::new(),
            });
    }

    Ok(dedupe.into_values().collect())
}

fn minerva_duration_is_expected(
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    big_sale: bool,
    timezone: chrono_tz::Tz,
) -> bool {
    let start_date = starts_at.with_timezone(&timezone).date_naive();
    let end_date = ends_at.with_timezone(&timezone).date_naive();
    let expected_days = if big_sale { 4 } else { 2 };
    end_date.signed_duration_since(start_date).num_days() == expected_days
}

fn parse_minerva_inventory(
    document: &Html,
    locale: &LocaleConfig,
) -> HashMap<u32, Vec<MinervaItem>> {
    let lines = flatten_text(document);
    let list_re = Regex::new(r"(?i)\b(?:List|Liste)\s*(\d+)\b").expect("valid regex");
    let price_re = Regex::new(r"(?i)^([0-9][0-9.,]*)\s*Gold$").expect("valid regex");
    let mut result: HashMap<u32, Vec<MinervaItem>> = HashMap::new();

    for (index, line) in lines.iter().enumerate() {
        if !line.to_lowercase().contains("minerva") {
            continue;
        }
        let Some(caps) = list_re.captures(line) else {
            continue;
        };
        let Ok(list) = caps[1].parse::<u32>() else {
            continue;
        };

        let mut items = Vec::new();
        let mut cursor = index + 1;
        let stop = (index + 120).min(lines.len());
        while cursor < stop {
            let candidate = &lines[cursor];
            if cursor > index + 4
                && candidate.to_lowercase().contains("minerva")
                && list_re.is_match(candidate)
            {
                break;
            }
            if candidate.starts_with("Plan:") || candidate.starts_with("Bauplan:") {
                let mut price = None;
                for price_line in lines.iter().take((cursor + 6).min(stop)).skip(cursor + 1) {
                    if let Some(price_caps) = price_re.captures(price_line) {
                        let digits = price_caps[1].replace([',', '.'], "");
                        price = digits.parse::<u32>().ok();
                        break;
                    }
                }
                if let Some(price_gold) = price {
                    items.push(MinervaItem {
                        name: candidate.clone(),
                        price_gold,
                    });
                }
            }
            cursor += 1;
        }

        if !items.is_empty() {
            result.entry(list).or_insert(items);
        }
    }

    if result.is_empty() {
        eprintln!(
            "warning: no Minerva inventory found on {} homepage; schedule will still be published",
            locale.code
        );
    }

    result
}

pub fn fetch_events(
    client: &HttpClient,
    locale: &LocaleConfig,
    now: DateTime<Utc>,
) -> Result<EventsFeed> {
    let html = client.get_text(locale.nuka_events_url)?;
    let document = Html::parse_document(&html);
    let events = parse_events(&document, locale, now)
        .with_context(|| format!("parse {} Nuka Knights event calendar", locale.code))?;

    if events.is_empty() {
        bail!("Nuka Knights parser returned no events; refusing to overwrite good data");
    }

    let mut active: Vec<Event> = events
        .iter()
        .filter(|event| event.active)
        .cloned()
        .collect();
    let mut upcoming: Vec<Event> = events
        .into_iter()
        .filter(|event| event.starts_at > now)
        .take(100)
        .collect();
    active.sort_by_key(|event| event.starts_at);
    upcoming.sort_by_key(|event| event.starts_at);

    Ok(EventsFeed {
        schema_version: 1,
        generated_at: now,
        locale: locale.code.to_string(),
        timezone: locale.timezone.name().to_string(),
        source: SourceRef {
            provider: "Nuka Knights".to_string(),
            url: locale.nuka_events_url.to_string(),
        },
        active,
        upcoming,
    })
}

fn parse_events(document: &Html, locale: &LocaleConfig, now: DateTime<Utc>) -> Result<Vec<Event>> {
    let selector =
        Selector::parse("a[href*='/event/'], a[href*='/events/']").expect("valid selector");
    let base = Url::parse(locale.nuka_events_url)?;
    let mut grouped: BTreeMap<String, Vec<String>> = BTreeMap::new();

    for anchor in document.select(&selector) {
        let Some(href) = anchor.value().attr("href") else {
            continue;
        };
        let absolute = base.join(href).unwrap_or_else(|_| base.clone()).to_string();
        let text = normalize_ws(&anchor.text().collect::<Vec<_>>().join(" "));
        if text.is_empty() {
            continue;
        }
        let entry = grouped.entry(absolute).or_default();
        if !entry.contains(&text) {
            entry.push(text);
        }
    }

    let mut events = Vec::new();
    for (url, texts) in grouped {
        let range = texts
            .iter()
            .find_map(|text| parse_nuka_range(text, locale.code, locale.timezone));
        let moment = texts
            .iter()
            .find_map(|text| parse_nuka_moment(text, locale.code, locale.timezone));

        let (starts_at, ends_at) = if let Some((start, end)) = range {
            (start, Some(end))
        } else if let Some(start) = moment {
            (start, None)
        } else {
            continue;
        };

        let title = texts
            .iter()
            .filter(|text| parse_nuka_range(text, locale.code, locale.timezone).is_none())
            .filter(|text| parse_nuka_moment(text, locale.code, locale.timezone).is_none())
            .filter(|text| text.chars().any(char::is_alphabetic))
            .filter(|text| {
                let lower = text.to_lowercase();
                !lower.starts_with("starts in")
                    && !lower.starts_with("ends in")
                    && !lower.starts_with("start in")
                    && !lower.starts_with("ende in")
                    && !lower.starts_with("startet in")
                    && !lower.starts_with("endet in")
            })
            .max_by_key(|text| text.len())
            .cloned();

        let Some(title) = title else {
            continue;
        };
        let active = starts_at <= now && ends_at.map(|end| now < end).unwrap_or(false);
        let tags = event_tags(&title);

        events.push(Event {
            title,
            url,
            tags,
            starts_at,
            ends_at,
            starts_at_local: to_local_string(starts_at, locale.timezone),
            ends_at_local: ends_at.map(|end| to_local_string(end, locale.timezone)),
            active,
        });
    }

    events.sort_by_key(|event| event.starts_at);
    events.dedup_by(|left, right| left.url == right.url);
    Ok(events)
}

fn event_tags(title: &str) -> Vec<String> {
    let lower = title.to_lowercase();
    let mappings: &[(&str, &[&str])] = &[
        ("treasure_hunter", &["treasure hunter", "schatzsucher"]),
        (
            "double_score",
            &[
                "double score",
                "doppelte score",
                "doppelter score",
                "doppel-score",
            ],
        ),
        (
            "double_xp",
            &["double xp", "doppelte ep", "doppelter ep", "doppel ep"],
        ),
        (
            "mutated_events",
            &[
                "mutated public events",
                "mutierte öffentliche events",
                "mutierte events",
            ],
        ),
        (
            "double_mutations",
            &[
                "double mutations",
                "doppelte mutationen",
                "doppelmutationen",
            ],
        ),
        (
            "spooky_scorched",
            &["spooky scorched", "gruselige verbrannte"],
        ),
        ("fasnacht", &["fasnacht"]),
        ("minerva", &["minerva"]),
        ("maintenance", &["maintenance", "wartung"]),
        ("caps_a_plenty", &["caps-a-plenty", "reichlich kronkorken"]),
        ("gold_rush", &["gold rush", "goldrausch"]),
        ("legendary_sale", &["legendary sale", "legendäre angebote"]),
        (
            "holiday_scorched",
            &["holiday scorched", "feiertags verbrannte"],
        ),
        (
            "mothman_equinox",
            &["mothman equinox", "mottenmann äquinoktium"],
        ),
        ("meat_week", &["meat week", "fleischwoche"]),
        (
            "invaders_from_beyond",
            &["invaders from beyond", "invasoren aus dem all"],
        ),
        ("mischief_night", &["mischief night", "nacht des unfugs"]),
        ("anniversary", &["anniversary", "geburtstags event"]),
        ("seasonal_fish", &["seasonal fish", "saisonale fisch"]),
    ];
    let mut tags: Vec<String> = mappings
        .iter()
        .filter(|(_, needles)| needles.iter().any(|needle| lower.contains(needle)))
        .map(|(tag, _)| (*tag).to_string())
        .collect();
    let seasonal = [
        "fasnacht",
        "mothman equinox",
        "mottenmann äquinoktium",
        "meat week",
        "fleischwoche",
        "invaders from beyond",
        "invasoren aus dem all",
        "spooky scorched",
        "gruselige verbrannte",
        "holiday scorched",
        "festliche verbrannte",
        "mischief night",
        "nacht des unfugs",
        "seasonal event",
        "saisonales event",
    ];
    if seasonal.iter().any(|needle| lower.contains(needle))
        || tags.iter().any(|tag| {
            matches!(
                tag.as_str(),
                "treasure_hunter"
                    | "spooky_scorched"
                    | "fasnacht"
                    | "holiday_scorched"
                    | "mothman_equinox"
                    | "meat_week"
                    | "invaders_from_beyond"
                    | "mischief_night"
                    | "seasonal_fish"
            )
        })
    {
        tags.push("seasonal_event".to_string());
    }
    tags.sort();
    tags.dedup();
    tags
}

#[cfg(test)]
mod tests {
    use super::*;

    fn locale(code: &str) -> &'static LocaleConfig {
        crate::config::LOCALES
            .iter()
            .find(|locale| locale.code == code)
            .unwrap()
    }

    #[test]
    fn parses_challenges_without_modal_tip_content() {
        let document = Html::parse_document(
            r#"
            <div class="mod_fallout76challenges_daily">
              <li class="list-group-item">
                <div class="col-9"><b>1st</b> Kill a Gulper (<b>3</b>)
                  <button>Tips</button><div class="modal">Challenge: wrong text</div>
                </div>
                <div><span class="badge badge-secondary">250</span></div>
              </li>
            </div>
            "#,
        );
        let start = Utc.with_ymd_and_hms(2026, 9, 24, 16, 0, 0).unwrap();
        let reset = Utc.with_ymd_and_hms(2026, 9, 25, 16, 0, 0).unwrap();
        let feed = parse_challenges(
            &document,
            ".mod_fallout76challenges_daily",
            locale("en-US"),
            start,
            SourceRef {
                provider: "Nuka Knights".to_string(),
                url: "https://example.com".to_string(),
            },
            start,
            reset,
        )
        .unwrap();

        assert_eq!(feed.challenges.len(), 1);
        assert_eq!(feed.challenges[0].name, "Kill a Gulper");
        assert_eq!(feed.challenges[0].target, Some(3));
        assert_eq!(feed.challenges[0].score_reward, 250);
    }

    #[test]
    fn extracts_only_guide_links_from_each_challenge_modal() {
        let document = Html::parse_document(
            r#"
            <div class="mod_fallout76challenges_weekly">
              <ul><li class="list-group-item">
                <div class="col-9">Scrap junk to produce Acid (<b>15</b>)
                  <button>Tips</button>
                  <div class="modal"><div class="modal-body">
                    <article><figure><a href="/articles/ignore-image.html">image</a></figure>
                      <h3><a href="/articles/tip-for-all-scrap-junk-challenges.html">Scrapping guide</a></h3>
                      <a href="/articles/tip-for-all-scrap-junk-challenges.html#comments">comments</a>
                    </article>
                    <article><h3><a href="/articles/tip-for-all-scrap-junk-challenges.html?x=1">Duplicate</a></h3></article>
                    <article><h3><a href="https://evil.example/articles/fake.html">Invalid host</a></h3></article>
                    <article><h3><a href="/login">Invalid path</a></h3></article>
                    <article><h3><a href="https://nukaknights.com/articles/another-guide.html">Another guide</a></h3></article>
                  </div></div>
                </div>
                <span class="badge-secondary">1000</span>
              </li><li class="list-group-item">
                <div class="col-9">Kill a Scorched (<b>30</b>)</div>
                <span class="badge-secondary">1000</span>
              </li></ul>
            </div>
            "#,
        );
        let start = Utc.with_ymd_and_hms(2026, 12, 1, 17, 0, 0).unwrap();
        let feed = parse_challenges(
            &document, ".mod_fallout76challenges_weekly", locale("en-US"),
            start,
            SourceRef { provider: "Nuka Knights".to_string(), url: "https://nukaknights.com/en/".to_string() },
            start, start + Duration::days(7),
        ).unwrap();
        assert_eq!(feed.challenges[0].name, "Scrap junk to produce Acid");
        assert_eq!(feed.challenges[0].target, Some(15));
        assert_eq!(feed.challenges[0].tips.len(), 2);
        assert_eq!(feed.challenges[0].tips[0].title, "Scrapping guide");
        assert_eq!(feed.challenges[0].tips[0].url, "https://nukaknights.com/articles/tip-for-all-scrap-junk-challenges.html");
        assert!(feed.challenges[1].tips.is_empty());
    }

    #[test]
    fn older_challenges_deserialize_without_tips() {
        let challenge: Challenge = serde_json::from_str(
            r#"{"name":"Kill a Scorched","target":30,"score_reward":1000}"#
        ).unwrap();
        assert!(challenge.tips.is_empty());
        assert!(serde_json::to_value(challenge).unwrap().get("tips").is_none());
    }

    #[test]
    fn finds_challenges_by_localized_heading_when_css_class_changes() {
        let document = Html::parse_document(
            r#"
            <section class="new-challenge-widget">
              <div><h4>Tages Challenges</h4></div>
              <div>
                <ul><li class="list-group-item">
                  <div class="col-9">Sammle Holz. (<b>5</b>)</div>
                  <div><span class="badge badge-secondary">250</span></div>
                </li></ul>
              </div>
            </section>
            "#,
        );
        let start = Utc.with_ymd_and_hms(2026, 10, 3, 16, 0, 0).unwrap();
        let reset = Utc.with_ymd_and_hms(2026, 10, 4, 16, 0, 0).unwrap();
        let feed = parse_challenges(
            &document,
            ".mod_fallout76challenges_daily",
            locale("de-DE"),
            start,
            SourceRef {
                provider: "Nuka Knights".to_string(),
                url: "https://example.com".to_string(),
            },
            start,
            reset,
        )
        .unwrap();

        assert_eq!(feed.challenges.len(), 1);
        assert_eq!(feed.challenges[0].name, "Sammle Holz.");
        assert_eq!(feed.challenges[0].target, Some(5));
    }

    #[test]
    fn missing_challenge_widget_keeps_existing_data() {
        let document = Html::parse_document("<main>Challenges are updating</main>");
        let start = Utc.with_ymd_and_hms(2026, 10, 3, 16, 0, 0).unwrap();
        let result = parse_challenges(
            &document,
            ".mod_fallout76challenges_daily",
            locale("en-US"),
            start,
            SourceRef {
                provider: "Nuka Knights".to_string(),
                url: "https://example.com".to_string(),
            },
            start,
            start + Duration::days(1),
        );

        assert!(optional_challenge_feed(result, "en-US", "daily").is_none());
    }

    #[test]
    fn parses_minerva_entries_with_expected_regular_and_big_sale_durations() {
        let document = Html::parse_document(
            r#"
            <h2>Minerva (List 3)</h2>
            <p>Location: Crater</p>
            <p>Mo, 28th Sep 2026 (12:00) - We, 30th Sep 2026 (12:00)</p>
            <h2>Minerva's Big Sale (List 4)</h2>
            <p>Location: Whitespring</p>
            <p>Th, 8th Oct 2026 (12:00) - Mo, 12th Oct 2026 (12:00)</p>
            "#,
        );
        let now = Utc.with_ymd_and_hms(2026, 9, 1, 0, 0, 0).unwrap();
        let schedule = parse_minerva_schedule(&document, locale("en-US"), now).unwrap();

        assert_eq!(schedule.len(), 2);
        let regular = schedule.iter().find(|sale| sale.list == 3).unwrap();
        let big_sale = schedule.iter().find(|sale| sale.list == 4).unwrap();
        assert!(!regular.big_sale);
        assert!(big_sale.big_sale);
        assert!(minerva_duration_is_expected(
            regular.starts_at,
            regular.ends_at,
            regular.big_sale,
            locale("en-US").timezone,
        ));
        assert!(minerva_duration_is_expected(
            big_sale.starts_at,
            big_sale.ends_at,
            big_sale.big_sale,
            locale("en-US").timezone,
        ));
    }

    #[test]
    fn bounds_minerva_entry_at_the_next_heading_and_deduplicates() {
        let document = Html::parse_document(
            r#"
            <h2>Minerva's Big Sale (List 4)</h2>
            <p>Location: Whitespring</p>
            <h2>Minerva (List 5)</h2>
            <p>Location: Foundation</p>
            <p>Mo, 19th Oct 2026 (12:00) - We, 21st Oct 2026 (12:00)</p>
            <h2>Minerva (List 5)</h2>
            <p>Location: Foundation</p>
            <p>Mo, 19th Oct 2026 (12:00) - We, 21st Oct 2026 (12:00)</p>
            "#,
        );
        let now = Utc.with_ymd_and_hms(2026, 9, 1, 0, 0, 0).unwrap();
        let schedule = parse_minerva_schedule(&document, locale("en-US"), now).unwrap();

        assert_eq!(schedule.len(), 1);
        assert_eq!(schedule[0].list, 5);
        assert_eq!(schedule[0].location, "Foundation");
        assert_eq!(
            schedule[0]
                .starts_at
                .with_timezone(&locale("en-US").timezone)
                .date_naive(),
            chrono::NaiveDate::from_ymd_opt(2026, 10, 19).unwrap()
        );
        let unique: std::collections::HashSet<_> = schedule
            .iter()
            .map(|sale| (sale.list, sale.starts_at))
            .collect();
        assert_eq!(unique.len(), schedule.len());
    }

    #[test]
    fn derives_big_sale_only_from_the_heading() {
        let document = Html::parse_document(
            r#"
            <h2>Minerva's Big Sale (List 4)</h2>
            <p>Location: Whitespring</p>
            <p>Th, 8th Oct 2026 (12:00) - Sa, 10th Oct 2026 (12:00)</p>
            "#,
        );
        let now = Utc.with_ymd_and_hms(2026, 9, 1, 0, 0, 0).unwrap();
        let schedule = parse_minerva_schedule(&document, locale("en-US"), now).unwrap();

        assert_eq!(schedule.len(), 1);
        assert!(schedule[0].big_sale);
        assert!(!minerva_duration_is_expected(
            schedule[0].starts_at,
            schedule[0].ends_at,
            schedule[0].big_sale,
            locale("en-US").timezone,
        ));
    }

    #[test]
    fn parses_localized_nuke_periods_as_the_same_instant() {
        let en = parse_nuke_period(
            "Nuke Codes (Week: 24th Sep -1st Oct 2026 (20:00))",
            locale("en-US"),
        )
        .unwrap();
        let de = parse_nuke_period(
            "Atomraketen Startcodes (Woche: 25.09.-02.10.2026 (02:00))",
            locale("de-DE"),
        )
        .unwrap();

        assert_eq!(en, de);
    }

    #[test]
    fn localized_nuke_code_widgets_have_identical_global_facts() {
        let en_document = Html::parse_document(
            r#"
            <div class="nuke-codes">
              <div class="row d-none d-md-flex">
                <div>Nuke Codes (Week: 24th Sep -1st Oct 2026 (20:00))</div>
                <div><b>Alpha:</b> 80919313</div>
                <div><b>Bravo:</b> 20605909</div>
                <div><b>Charlie:</b> 04526567</div>
              </div>
            </div>
            "#,
        );
        let de_document = Html::parse_document(
            r#"
            <div class="nuke-codes">
              <div class="row d-none d-md-flex">
                <div>Atomraketen Startcodes (Woche: 25.09.-02.10.2026 (02:00))</div>
                <div><b>Alpha:</b> 80919313</div>
                <div><b>Bravo:</b> 20605909</div>
                <div><b>Charlie:</b> 04526567</div>
              </div>
            </div>
            "#,
        );
        let now = Utc.with_ymd_and_hms(2026, 9, 25, 12, 0, 0).unwrap();
        let source = SourceRef {
            provider: "Nuka Knights".to_string(),
            url: "https://example.com".to_string(),
        };
        let en = parse_nuke_codes(&en_document, locale("en-US"), now, source.clone()).unwrap();
        let de = parse_nuke_codes(&de_document, locale("de-DE"), now, source).unwrap();

        assert_eq!(
            (en.alpha, en.bravo, en.charlie),
            (de.alpha, de.bravo, de.charlie)
        );
        assert_eq!(en.valid_from, de.valid_from);
        assert_eq!(en.resets_at, de.resets_at);
    }

    #[test]
    fn classifies_compound_and_seasonal_events() {
        assert_eq!(
            event_tags("Seasonal Fish Run, Treasure Hunter and Double Mutations"),
            vec![
                "double_mutations",
                "seasonal_event",
                "seasonal_fish",
                "treasure_hunter"
            ]
        );
        assert_eq!(
            event_tags("Update / Wartung für Patch 70"),
            vec!["maintenance"]
        );
    }
}
