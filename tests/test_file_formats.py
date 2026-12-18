from itertools import permutations

import pytest
from markupsafe import escape

from wolfworks.file_formats.formats import FILE_FORMATS


def test_file_formats_page_loads(client):
    response = client.get(
        "/file-formats/"
    )

    assert response.status_code == 200


def test_file_formats_page_title(client):
    response = client.get(
        "/file-formats/"
    )

    assert b"File Formats" in response.data


def test_file_formats_page_lists_tools(client):
    response = client.get(
        "/file-formats/"
    )

    assert "Planned tools" not in response.text
    for path in ("reference", "json", "csv", "compare"):
        assert f'href="/file-formats/{path}/"' in response.text
    assert "Ohm" not in response.text and "VLAN Planner" not in response.text


@pytest.mark.parametrize("kind", ["json", "csv"])
def test_editor_only_processes_data_in_browser(client, kind):
    path = f"/file-formats/{kind}/"
    response = client.get(path)
    assert response.status_code == 200
    assert f'data-editor="{kind}"' in response.text
    assert '<form' not in response.text
    assert 'type="file"' in response.text
    assert "file_editor.mjs" in response.text
    assert response.cache_control.no_store
    policy = response.headers["Content-Security-Policy"]
    for rule in ("connect-src 'none'", "form-action 'none'", "object-src 'none'"):
        assert rule in policy
    assert client.post(path, data={"input": "test"}).status_code == 405


@pytest.mark.parametrize("script", ["file_editor.mjs", "file_data.mjs"])
def test_file_modules_use_javascript_mime_type(client, script):
    with client.get("/static/js/" + script) as response:
        assert response.status_code == 200
        assert response.mimetype in ("application/javascript", "text/javascript")


def test_all_comparison_pairs_preserve_order_and_match_catalog(client):
    for left, right in permutations(FILE_FORMATS, 2):
        response = client.get("/file-formats/compare/", query_string={"left": left, "right": right})
        assert response.status_code == 200
        html = response.text
        assert html.index(f'href="/file-formats/reference/{left}/"') < html.index(
            f'href="/file-formats/reference/{right}/"'
        )
        for key in (left, right):
            for field in ("full_name", "best_for", "tradeoff"):
                assert str(escape(FILE_FORMATS[key][field])) in html


def test_differences_filter_and_defaults(client):
    full = client.get("/file-formats/compare/?left=csv").text
    assert 'aria-label="CSV and TSV"' in full
    assert '<th scope="row">Storage</th>' in full
    filtered = client.get("/file-formats/compare/?left=CSV&right=tsv&differences=1").text
    assert '<th scope="row">Storage</th>' not in filtered
    assert '<th scope="row">Extensions</th>' in filtered
    assert 'value="1" checked' in filtered
    assert 'aria-label="JSON and YAML"' in client.get("/file-formats/compare/").text


@pytest.mark.parametrize("query", ["left=json&right=json", "right=unknown", "left=<bad>", "right="])
def test_comparison_rejects_invalid_selection(client, query):
    html = client.get("/file-formats/compare/?" + query).text
    assert 'role="alert"' in html
    assert '<table' not in html and '<bad>' not in html


REQUIRED_FIELDS = {
    "name",
    "full_name",
    "extensions",
    "category",
    "storage",
    "human_readable",
    "supports_comments",
    "common_uses",
    "best_for",
    "tradeoff",
}


def test_file_format_database_not_empty():
    assert FILE_FORMATS


@pytest.mark.parametrize(
    "format_id,format_data",
    FILE_FORMATS.items(),
)
def test_file_format_has_required_fields(
    format_id,
    format_data,
):
    assert REQUIRED_FIELDS <= format_data.keys()


@pytest.mark.parametrize(
    "format_id,format_data",
    FILE_FORMATS.items(),
)
def test_file_format_extensions_are_valid(
    format_id,
    format_data,
):
    assert format_data["extensions"]

    for extension in format_data["extensions"]:
        assert extension.startswith(".")


@pytest.mark.parametrize(
    "format_id,format_data",
    FILE_FORMATS.items(),
)
def test_file_format_boolean_fields(
    format_id,
    format_data,
):
    assert isinstance(
        format_data["human_readable"],
        bool,
    )

    assert isinstance(
        format_data["supports_comments"],
        bool,
    )


@pytest.mark.parametrize(
    "format_id,format_data",
    FILE_FORMATS.items(),
)
def test_file_format_common_uses(
    format_id,
    format_data,
):
    assert format_data["common_uses"]

    assert all(
        isinstance(use, str)
        for use in format_data["common_uses"]
    )
    
def test_format_reference_page_loads(client):
    response = client.get(
        "/file-formats/reference/"
    )

    assert response.status_code == 200
    assert b"File Format Reference" in response.data


@pytest.mark.parametrize(
    "format_id,format_data",
    FILE_FORMATS.items(),
)
def test_reference_lists_formats(
    client,
    format_id,
    format_data,
):
    response = client.get(
        "/file-formats/reference/"
    )

    assert format_data["name"].encode() in response.data


@pytest.mark.parametrize(
    "format_id,format_data",
    FILE_FORMATS.items(),
)
def test_format_detail_pages_load(
    client,
    format_id,
    format_data,
):
    response = client.get(
        f"/file-formats/reference/{format_id}/"
    )

    assert response.status_code == 200
    assert f'href="/file-formats/compare/?left={format_id}"' in response.text

    assert (
        format_data["name"].encode()
        in response.data
    )

    assert (
        str(escape(format_data["full_name"])).encode()
        in response.data
    )


def test_unknown_format_returns_404(client):
    response = client.get(
        "/file-formats/reference/not-a-format/"
    )

    assert response.status_code == 404
