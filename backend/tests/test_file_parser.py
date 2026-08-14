from pathlib import Path

from utils.file_parser import FileParser


def test_extract_txt(tmp_path):
    path = tmp_path / 'brief.txt'
    path.write_text('Budget is $500K. Sarah Chen is the CFO.', encoding='utf-8')
    text = FileParser.extract_text(str(path))
    assert 'Sarah Chen' in text


def test_extract_multiple(tmp_path):
    a = tmp_path / 'a.md'
    b = tmp_path / 'b.txt'
    a.write_text('# Title\nContext', encoding='utf-8')
    b.write_text('More context', encoding='utf-8')
    merged = FileParser.extract_from_multiple([str(a), str(b)])
    assert 'a.md' in merged
    assert 'More context' in merged
