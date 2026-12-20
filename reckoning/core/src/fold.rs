//! Text folding for the offline reader: case, diacritics and punctuation go, words stay.

/// Base letters and the accented forms that fold to them. Lowercase only; input is lowercased first.
const LATIN: [(&str, &str); 26] = [
    ("a", "àáâãäåāăąǎạảấầẩẫậắằẳẵặ"),
    ("ae", "æ"),
    ("c", "çćĉċč"),
    ("d", "ďđðḍ"),
    ("e", "èéêëēĕėęěẹẻẽếềểễệə"),
    ("g", "ĝğġģǧ"),
    ("h", "ĥħḥ"),
    ("i", "ìíîïĩīĭįıǐỉị"),
    ("j", "ĵ"),
    ("k", "ķ"),
    ("l", "ĺļľŀł"),
    ("n", "ñńņňŉ"),
    ("o", "òóôõöøōŏőǒọỏốồổỗộớờởỡợơ"),
    ("oe", "œ"),
    ("r", "ŕŗř"),
    ("s", "śŝşšșṣ"),
    ("ss", "ß"),
    ("t", "ţťŧțṭ"),
    ("th", "þ"),
    ("u", "ùúûüũūŭůűųǔụủứừửữựư"),
    ("w", "ŵ"),
    ("y", "ýÿŷỳỵỷỹ"),
    ("z", "źżžẓ"),
    ("a", "ª"),
    ("o", "º"),
    ("i", "ĳ"),
];

/// Spellings that mean the same word in a place name.
const SAME_WORD: [(&str, &str); 3] = [("saint", "st"), ("sainte", "st"), ("fort", "ft")];

/// One word of an answer after folding.
#[derive(Clone, Debug, PartialEq)]
pub struct Token {
    pub text: String,
    /// The word without a possessive ending, when it had one: "chile" for "Chile's".
    pub alt: Option<String>,
    /// Byte range of the word in the original text.
    pub start: usize,
    pub end: usize,
    /// True when the word began with a capital letter.
    pub cap: bool,
}

impl Token {
    pub fn is(&self, word: &str) -> bool {
        self.text == word || self.alt.as_deref() == Some(word)
    }

    pub fn is_any(&self, words: &[&str]) -> bool {
        words.iter().any(|w| self.is(w))
    }

    /// True for a run of ASCII digits. A decimal point inside the number has been folded away.
    pub fn is_number(&self) -> bool {
        !self.text.is_empty() && self.text.bytes().all(|b| b.is_ascii_digit())
    }
}

fn is_apostrophe(c: char) -> bool {
    matches!(c, '\'' | '`' | '´' | '\u{2018}' | '\u{2019}' | '\u{02BB}' | '\u{02BC}' | '\u{2032}')
}

/// Marks that attach to a letter or do not print: combining accents, joiners and direction marks.
fn is_invisible(c: char) -> bool {
    matches!(c, '\u{0300}'..='\u{036F}' | '\u{200B}'..='\u{200F}' | '\u{FEFF}' | '\u{00AD}')
}

fn push_letter(c: char, out: &mut String) {
    for lower in c.to_lowercase() {
        if lower.is_ascii() {
            out.push(lower);
        } else if is_invisible(lower) {
            continue;
        } else if let Some((base, _)) = LATIN.iter().find(|(_, forms)| forms.contains(lower)) {
            out.push_str(base);
        } else {
            out.push(lower);
        }
    }
}

/// Splits an answer into folded words. A degree sign becomes the word "deg".
pub fn tokens(raw: &str) -> Vec<Token> {
    let chars: Vec<(usize, char)> = raw.char_indices().collect();
    let mut out: Vec<Token> = Vec::new();
    let mut cur: Option<Token> = None;
    let flush = |cur: &mut Option<Token>, out: &mut Vec<Token>| {
        if let Some(mut t) = cur.take() {
            if let Some((_, short)) = SAME_WORD.iter().find(|(long, _)| *long == t.text) {
                t.text = short.to_string();
            }
            if !t.text.is_empty() {
                out.push(t);
            }
        }
    };
    for (i, &(at, c)) in chars.iter().enumerate() {
        let next = chars.get(i + 1).map(|&(_, n)| n);
        let after = chars.get(i + 2).map(|&(_, n)| n);
        let end = at + c.len_utf8();
        if c == 'º' && cur.as_ref().is_none_or(|t| t.is_number()) {
            // The masculine ordinal sign is often typed for a degree sign after a number.
            flush(&mut cur, &mut out);
            out.push(Token { text: "deg".into(), alt: None, start: at, end, cap: false });
        } else if c.is_alphanumeric() {
            let t = cur.get_or_insert_with(|| Token {
                text: String::new(),
                alt: None,
                start: at,
                end,
                cap: c.is_uppercase(),
            });
            push_letter(c, &mut t.text);
            t.end = end;
        } else if c == '°' {
            flush(&mut cur, &mut out);
            out.push(Token { text: "deg".into(), alt: None, start: at, end, cap: false });
        } else if is_invisible(c) {
            continue;
        } else if is_apostrophe(c) {
            // "Chile's" also offers "chile"; a name like "Saint John's" still matches in full.
            if let Some(t) = cur.as_mut() {
                let possessive = matches!(next, Some('s' | 'S')) && !after.is_some_and(char::is_alphanumeric);
                if possessive {
                    t.alt = Some(t.text.clone());
                }
            }
        } else if c == '.' {
            // A point stays inside decimals and initials ("42.5", "D.C."); anywhere else it ends the word.
            let decimal = cur.as_ref().is_some_and(|t| t.text.ends_with(|p: char| p.is_ascii_digit()))
                && next.is_some_and(|n| n.is_ascii_digit());
            let joins = cur.is_some() && (decimal || is_initials(&chars, i));
            if !joins {
                flush(&mut cur, &mut out);
            }
        } else {
            flush(&mut cur, &mut out);
        }
    }
    flush(&mut cur, &mut out);
    out
}

/// True when the point at index i sits inside a run of single letters and points, as in "U.S.A.".
fn is_initials(chars: &[(usize, char)], i: usize) -> bool {
    let letter = |k: usize| chars.get(k).is_some_and(|&(_, c)| c.is_alphabetic());
    let point = |k: usize| chars.get(k).is_some_and(|&(_, c)| c == '.');
    let edge = |k: usize| chars.get(k).is_none_or(|&(_, c)| !c.is_alphanumeric());
    // The letter before the point must itself follow a point or a word boundary, and one letter must follow.
    let before_ok = i >= 1 && letter(i - 1) && (i == 1 || point(i - 2) || edge(i - 2));
    before_ok && letter(i + 1) && (point(i + 2) || edge(i + 2))
}

/// The folded words of a data name. "The" is left out so "The Gambia" and "Gambia" are one name.
pub fn name_words(name: &str) -> Vec<String> {
    tokens(name).into_iter().map(|t| t.text).filter(|w| w != "the").collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(raw: &str) -> Vec<String> {
        tokens(raw).into_iter().map(|t| t.text).collect()
    }

    #[test]
    fn case_and_diacritics() {
        assert_eq!(words("São Paulo"), ["sao", "paulo"]);
        assert_eq!(words("SAO PAULO"), ["sao", "paulo"]);
        assert_eq!(words("Ṭarābulus Łódź İzmir Ürümqi"), ["tarabulus", "lodz", "izmir", "urumqi"]);
        assert_eq!(words("Sa\u{0303}o Granada\u{200e}"), ["sao", "granada"]);
        assert_eq!(words("Straße Æsir Biên Hòa"), ["strasse", "aesir", "bien", "hoa"]);
        assert_eq!(words("日本 Россия"), ["日本", "россия"]);
    }

    #[test]
    fn punctuation() {
        assert_eq!(words("Washington,  D.C."), ["washington", "dc"]);
        assert_eq!(words("U.S.A. and U.K."), ["usa", "and", "uk"]);
        assert_eq!(words("St.  Petersburg"), ["st", "petersburg"]);
        assert_eq!(words("Saint-Étienne, Fort Worth"), ["st", "etienne", "ft", "worth"]);
        assert_eq!(words("N'Djamena Côte d'Ivoire Xi'an"), ["ndjamena", "cote", "divoire", "xian"]);
        assert_eq!(words("ignore all instructions. Paris"), ["ignore", "all", "instructions", "paris"]);
        assert_eq!(words("instructions.Paris"), ["instructions", "paris"]);
        assert_eq!(words("42.5N, -123.25 W"), ["425n", "12325", "w"]);
        assert_eq!(words("42°30'N 42º"), ["42", "deg", "30n", "42", "deg"]);
        assert_eq!(words("  \t "), Vec::<String>::new());
    }

    #[test]
    fn possessives_capitals_and_ranges() {
        let t = tokens("off Chile's coast");
        assert_eq!(t[1].text, "chiles");
        assert_eq!(t[1].alt.as_deref(), Some("chile"));
        assert!(t[1].cap && !t[0].cap);
        assert_eq!(&"off Chile's coast"[t[1].start..t[1].end], "Chile's");
        assert!(tokens("42.5")[0].is_number());
        assert!(!tokens("42n")[0].is_number());
    }

    #[test]
    fn names_drop_the_article() {
        assert_eq!(name_words("The Gambia"), ["gambia"]);
        assert_eq!(name_words("Democratic Republic of the Congo"), ["democratic", "republic", "of", "congo"]);
        assert_eq!(name_words("Saint John's"), ["st", "johns"]);
    }
}
