use std::ops::Range;

pub const START_MARKER: &str = "# >>> nookat >>>";
pub const END_MARKER: &str = "# <<< nookat <<<";
const PATH_LINE: &str = r#"export PATH="$PATH:$HOME/.nookat/bin""#;

#[derive(Debug, PartialEq)]
pub struct UnterminatedBlock;

pub fn has_block(content: &[u8]) -> Result<bool, UnterminatedBlock> {
    Ok(!find_blocks(content)?.is_empty())
}

pub fn has_block_with_path_line(content: &[u8]) -> Result<bool, UnterminatedBlock> {
    Ok(find_blocks(content)?.into_iter().any(|block| {
        content[block]
            .split(|byte| *byte == b'\n')
            .any(|line| line == PATH_LINE.as_bytes())
    }))
}

pub fn with_block(content: &[u8]) -> Result<Vec<u8>, UnterminatedBlock> {
    if has_block_with_path_line(content)? {
        return Ok(content.to_vec());
    }

    let block = format!("{START_MARKER}\n{PATH_LINE}\n{END_MARKER}");
    if let Some(altered) = find_block(content, 0)? {
        let before = &content[..altered.start];
        let after = &content[altered.end..];
        return Ok([before, block.as_bytes(), after].concat());
    }

    let ends_with_a_whole_line = content.is_empty() || content.ends_with(b"\n");
    let addition = if ends_with_a_whole_line {
        format!("{block}\n")
    } else {
        format!("\n{block}")
    };
    Ok([content, addition.as_bytes()].concat())
}

pub fn without_blocks(content: &[u8]) -> Result<Vec<u8>, UnterminatedBlock> {
    let mut remaining = content.to_vec();
    while let Some(block) = find_block(&remaining, 0)? {
        remaining = cut_out(&remaining, block);
    }
    Ok(remaining)
}

fn cut_out(content: &[u8], block: Range<usize>) -> Vec<u8> {
    let before = &content[..block.start];
    let after = &content[block.end..];
    if after.is_empty() {
        before.strip_suffix(b"\n").unwrap_or(before).to_vec()
    } else {
        [before, after.strip_prefix(b"\n").unwrap_or(after)].concat()
    }
}

fn find_blocks(content: &[u8]) -> Result<Vec<Range<usize>>, UnterminatedBlock> {
    let mut blocks = Vec::new();
    let mut from = 0;
    while let Some(block) = find_block(content, from)? {
        from = block.end;
        blocks.push(block);
    }
    Ok(blocks)
}

fn find_block(content: &[u8], from: usize) -> Result<Option<Range<usize>>, UnterminatedBlock> {
    let Some(start) = find_line_starting_with(START_MARKER, content, from) else {
        return Ok(None);
    };
    let inside = start + START_MARKER.len();
    let next_start = find_line_starting_with(START_MARKER, content, inside);
    let end = find_line_starting_with(END_MARKER, content, inside)
        .filter(|end| next_start.is_none_or(|next| *end < next))
        .ok_or(UnterminatedBlock)?;
    Ok(Some(start..end + END_MARKER.len()))
}

fn find_line_starting_with(marker: &str, content: &[u8], from: usize) -> Option<usize> {
    (from..content.len()).find(|&index| {
        let starts_a_line = index == 0 || content[index - 1] == b'\n';
        starts_a_line && content[index..].starts_with(marker.as_bytes())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLOCK: &str =
        "# >>> nookat >>>\nexport PATH=\"$PATH:$HOME/.nookat/bin\"\n# <<< nookat <<<";

    #[test]
    fn the_block_follows_the_content_on_its_own_lines() {
        assert_eq!(with_block(b"").unwrap(), format!("{BLOCK}\n").as_bytes());
        assert_eq!(
            with_block(b"a=1\n").unwrap(),
            format!("a=1\n{BLOCK}\n").as_bytes()
        );
        assert_eq!(
            with_block(b"a=1").unwrap(),
            format!("a=1\n{BLOCK}").as_bytes()
        );
    }

    #[test]
    fn removing_the_block_gives_back_every_byte() {
        for original in [
            b"".as_slice(),
            b"\n",
            b"a=1",
            b"a=1\n",
            b"a=1\n\n",
            b"a=1\r\n",
            b"\xff\xfe not utf-8",
            b"\xff\xfe not utf-8\n",
        ] {
            let connected = with_block(original).unwrap();
            assert_eq!(without_blocks(&connected).unwrap(), original);
        }
    }

    #[test]
    fn adding_the_block_again_changes_nothing() {
        let once = with_block(b"a=1").unwrap();
        assert_eq!(with_block(&once).unwrap(), once);
    }

    #[test]
    fn a_block_without_the_path_line_is_restored_in_place() {
        for body in ["", "# export PATH=\"$PATH:$HOME/.nookat/bin\"\n", "b=2\n"] {
            let content = format!("a=1\n{START_MARKER}\n{body}{END_MARKER}\nc=3");

            assert_eq!(has_block(content.as_bytes()), Ok(true));
            assert_eq!(has_block_with_path_line(content.as_bytes()), Ok(false));
            assert_eq!(
                with_block(content.as_bytes()).unwrap(),
                format!("a=1\n{BLOCK}\nc=3").as_bytes()
            );
        }
    }

    #[test]
    fn keeps_what_was_added_after_the_block() {
        for original in ["a=1", "a=1\n"] {
            let mut content = with_block(original.as_bytes()).unwrap();
            if !content.ends_with(b"\n") {
                content.push(b'\n');
            }
            content.extend_from_slice(b"b=2\n");

            assert_eq!(without_blocks(&content).unwrap(), b"a=1\nb=2\n");
        }
    }

    #[test]
    fn keeps_what_was_glued_to_the_end_marker() {
        let mut content = with_block(b"a=1").unwrap();
        content.extend_from_slice(b"b=2\n");

        assert_eq!(without_blocks(&content).unwrap(), b"a=1\nb=2\n");
    }

    #[test]
    fn removes_every_block() {
        let content = format!("a=1\n{BLOCK}\nb=2\n{BLOCK}\n");
        assert_eq!(without_blocks(content.as_bytes()).unwrap(), b"a=1\nb=2\n");
    }

    #[test]
    fn a_block_that_does_not_end_before_the_next_one_is_unterminated() {
        for content in [
            format!("a=1\n{START_MARKER}\nb=2\n"),
            format!("{START_MARKER}\nb=2\n{BLOCK}\n"),
            format!("{BLOCK}\n{START_MARKER}\nb=2\n"),
        ] {
            assert_eq!(with_block(content.as_bytes()), Err(UnterminatedBlock));
            assert_eq!(without_blocks(content.as_bytes()), Err(UnterminatedBlock));
        }
    }

    #[test]
    fn a_marker_in_the_middle_of_a_line_is_not_a_block() {
        let content = format!("echo '{START_MARKER}'\n");
        assert_eq!(has_block(content.as_bytes()), Ok(false));
    }
}
