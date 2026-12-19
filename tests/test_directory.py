from html.parser import HTMLParser

from wolfworks.file_formats.formats import FILE_FORMATS


class PageLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = set()
        self.assets = set()
        self.current = set()

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "a":
            self.links.add(values.get("href", ""))
            if values.get("aria-current"):
                self.current.add(values["href"])
        if tag in {"script", "img", "link"}:
            self.assets.add(values.get("src") or values.get("href"))


def test_home_links_directly_to_each_available_tool(client):
    page = PageLinks()
    page.feed(client.get("/").text)
    assert {
        "/electrical/ohms-law/", "/electrical/voltage-divider/",
        "/electrical/resistance/", "/electrical/adc-dac/",
        "/electrical/analog-scaling/", "/electrical/clock-timing/",
        "/plc/", "/server-tools/", "/server-tools/ups-runtime/", "/file-formats/reference/", "/file-formats/json/",
        "/file-formats/csv/", "/file-formats/compare/",
        "/networking/", "/networking/subnets/", "/networking/hosts/",
        "/networking/vlans/",
    } <= page.links
    assert "/static/js/tool_search.js" in page.assets


def test_top_navigation_and_brand_are_shared_across_tools(client):
    for path, active in (("/", "/"), ("/electrical/ohms-law/", "/electrical/"),
                         ("/file-formats/json/", "/file-formats/"), ("/projects/", "/projects/")):
        html = client.get(path).text
        header = html.partition("</header>")[0]
        nav = PageLinks()
        nav.feed(header)
        assert {
            "/", "/?view=favorites", "/?view=recent", "/projects/",
            "/electrical/", "/plc/", "/server-tools/", "/file-formats/",
            "/networking/", "https://wolfworks.tech/",
        } <= nav.links
        assert nav.current == {active}
        assert '<img src="/static/images/wolfworks.webp"' in header
        assert 'rel="icon" type="image/webp" href="/static/images/wolfworks.webp"' in header


def test_navigation_and_assets_resolve(client):
    pending = {"/"}
    seen = set()
    assets = set()
    while pending:
        path = pending.pop()
        response = client.get(path)
        assert response.status_code == 200, path
        seen.add(path)
        page = PageLinks()
        page.feed(response.text)
        assert not page.links.intersection({"#", ""}), path
        pending.update(link for link in page.links if link.startswith("/") and link not in seen)
        assets.update(page.assets)
    assert {f"/file-formats/reference/{name}/" for name in FILE_FORMATS} <= seen
    for path in assets:
        response = client.get(path)
        try:
            assert response.status_code == 200, path
        finally:
            response.close()


def test_plc_and_scaling_share_the_same_ranges(client):
    def presets(path):
        html = client.get(path).text
        return html.split('<select id="signal_preset">')[1].split("</select>")[0]

    plc = presets("/plc/")
    assert plc == presets("/electrical/analog-scaling/")
    assert "4–20 mA" in plc and "±10 V" in plc
