use chrono::{DateTime, Local};

pub fn sanitize_filename_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        if matches!(
            ch,
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0'
        ) || ch.is_control()
        {
            out.push('_');
        } else {
            out.push(ch);
        }
    }
    let trimmed = out.trim().trim_matches('.');
    if trimmed.is_empty() {
        "capture".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

pub fn resolve_filename_template(
    template: &str,
    counter: u32,
    window_title: &str,
    width: u32,
    height: u32,
) -> String {
    resolve_filename_template_at(template, counter, window_title, width, height, Local::now())
}

pub fn resolve_filename_template_at(
    template: &str,
    counter: u32,
    window_title: &str,
    width: u32,
    height: u32,
    now: DateTime<Local>,
) -> String {
    let safe_title = sanitize_filename_component(window_title);
    let mut s = template.to_string();
    // Replace longest tokens first so `$Hpx` isn't partially eaten by `$H`.
    s = s.replace("$Hpx", &height.to_string());
    s = s.replace("$W", &width.to_string());
    s = s.replace("$Y", &now.format("%Y").to_string());
    s = s.replace("$M", &now.format("%m").to_string());
    s = s.replace("$D", &now.format("%d").to_string());
    s = s.replace("$H", &now.format("%H").to_string());
    s = s.replace("$N", &now.format("%M").to_string());
    s = s.replace("$S", &now.format("%S").to_string());
    s = s.replace("$C", &format!("{:04}", counter));
    s = s.replace("$T", &safe_title);
    sanitize_filename_component(&s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn expands_all_tokens_and_sanitizes() {
        let dt = Local.with_ymd_and_hms(2026, 12, 28, 9, 5, 7).unwrap();
        let out = resolve_filename_template_at(
            "Tack_$Y$M$D_$H$N$S_$C_$T_${W}x${Hpx}",
            42,
            "My:Win/App?*Title",
            1920,
            1080,
            dt,
        );
        assert!(out.contains("20261228_090507_0042"));
        assert!(out.contains("My_Win_App__Title"));
        assert!(!out.contains(':'));
        assert!(!out.contains('/'));
        assert!(!out.contains('?'));
        assert!(!out.contains('*'));
    }

    #[test]
    fn handles_hpx_before_h() {
        let dt = Local.with_ymd_and_hms(2026, 1, 2, 14, 30, 0).unwrap();
        let out = resolve_filename_template_at("$Wx$Hpx_$H", 1, "x", 800, 600, dt);
        assert_eq!(out, "800x600_14");
    }
}
