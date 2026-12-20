import csv
from io import StringIO

import pytest


def read_csv(response, filename):
    assert response.status_code == 200
    assert response.mimetype == "text/csv"
    assert response.headers["Content-Disposition"] == f'attachment; filename="{filename}.csv"'
    assert response.cache_control.no_store
    return list(csv.DictReader(StringIO(response.text)))


@pytest.mark.parametrize("path, expected", [
    ("", "192.168.10.0/26"),
    ("subnets/", "192.168.10.192/26"),
    ("hosts/", "61 required"),
    ("vlans/", "10.42.0.224/27"),
])
def test_examples_and_shared_controls(client, path, expected):
    response = client.get("/networking/" + path)
    assert response.status_code == 200
    assert expected in response.text
    assert 'id="network-results"' in response.text
    assert 'role="alert"' not in response.text
    assert "css/networking.css" in response.text
    assert "js/networking.js" in response.text
    assert '<details class="formula">' in response.text
    assert response.cache_control.private and response.cache_control.no_store


def test_network_working_includes_prefix_exceptions_and_rounding(client):
    for prefix, usable in [(30, "4 − 2 = 2"), (31, "Usable = 2"), (32, "Usable = 1")]:
        html = client.post("/networking/", data={"network": f"192.0.2.1/{prefix}"}).text
        assert usable in html
    lan = client.post("/networking/hosts/", data={"hosts": "9", "growth": "15", "gateway": "yes"}).text
    assert "ceil(9 × 15 / 100) = 2" in lan
    assert "12 + 2 → 16 addresses → /28" in lan


def test_analyzer_mask_and_bit_boundaries(client):
    html = client.post("/networking/", data={"network": "10.42.3.63 255.255.255.224"}).text
    assert "Broadcast address" in html
    assert "10.42.3.32/27" in html and "10.42.3.62" in html
    assert html.count('<span class="net-bit">') == 27
    assert html.count('<span class="host-bit">') == 5
    assert "0.0.0.31" in html


def test_invalid_inputs_preserved_and_no_stale_results(client):
    html = client.post("/networking/", data={"network": "<bad>/24"}).text
    assert html.count("four IPv4 octets") == 1
    assert 'role="alert"' in html
    assert 'value="&lt;bad&gt;/24"' in html
    assert "<bad>" not in html
    assert 'id="network-results"' not in html


def test_hosts_with_optional_growth_and_parent(client):
    url = "/networking/hosts/"
    data = {"hosts": "62", "growth": "", "network": "192.168.18.8/24"}
    html = client.post(url, data=data).text
    assert "192.168.18.0/26" in html and "62 required" in html
    assert "1 gateway" not in html
    data.update(gateway="yes", network="192.168.18.0/26")
    html = client.post(url, data=data).text
    assert "A /25 LAN will not fit inside 192.168.18.0/26" in html
    assert 'value="yes" checked' in html
    assert 'id="network-results"' not in html


def test_split_csv_includes_spare_and_all_rows_across_pages(client):
    data = {"network": "10.1.0.12/24", "target": "17", "page": "2"}
    html = client.post("/networking/subnets/", data=data).text
    assert "15 spare" in html
    assert "10.1.0.128/29" in html and "10.1.0.0/29" not in html
    response = client.post("/networking/subnets/", data={**data, "export": "csv"})
    rows = read_csv(response, "subnets-1-32")
    assert len(rows) == 32
    assert rows[0] == {
        "Number": "1", "Status": "Planned", "CIDR": "10.1.0.0/29", "Mask": "255.255.255.248",
        "First host": "10.1.0.1", "Last host": "10.1.0.6", "Broadcast": "10.1.0.7", "Usable": "6",
    }
    assert rows[16]["Status"] == "Planned"
    assert rows[17]["Status"] == "Spare"
    assert rows[-1]["Broadcast"] == "10.1.0.255"


def test_split_point_to_point_csv(client):
    response = client.post("/networking/subnets/", data={
        "network": "10.10.0.0/30", "target": "/31", "export": "csv",
    })
    rows = read_csv(response, "subnets-1-2")
    assert rows[1]["First host"] == "10.10.0.2" and rows[1]["Last host"] == "10.10.0.3"
    assert rows[1]["Broadcast"] == "" and rows[1]["Usable"] == "2"


def test_last_page_of_entire_ipv4_space_is_bounded(client):
    data = {"network": "0.0.0.0/0", "target": "/32", "page": "268435456"}
    html = client.post("/networking/subnets/", data=data).text
    assert "255.255.255.255/32" in html and "Export page CSV" in html
    assert html.count('<th scope="row">') == 16
    response = client.post("/networking/subnets/", data={**data, "export": "csv"})
    rows = read_csv(response, "subnets-4294967281-4294967296")
    assert len(rows) == 16 and rows[0]["CIDR"] == "255.255.255.240/32"
    assert rows[-1]["Broadcast"] == "" and rows[-1]["Usable"] == "1"


@pytest.mark.parametrize("target, page", [("/23", 1), ("0", 1), ("4", 0), ("32", 3)])
def test_invalid_split_cannot_export(client, target, page):
    response = client.post("/networking/subnets/", data={
        "network": "10.10.0.0/24", "target": target, "page": page, "export": "csv",
    })
    assert response.mimetype == "text/html"
    assert 'role="alert"' in response.text and 'id="network-results"' not in response.text


def test_vlan_export_preserves_names_and_neutralizes_formulas(client):
    data = {
        "network": "10.15.0.0/24", "growth": "20", "vlan_id": ["10", "20", "30", "40", "50"],
        "name": ['Lab, "A" <test>', " =1+2", "+4", "-3", "@name"],
        "devices": ["10", "50", "1", "1", "1"],
    }
    html = client.post("/networking/vlans/", data=data).text
    assert "&lt;test&gt;" in html and "<test>" not in html
    response = client.post("/networking/vlans/", data={**data, "export": "csv"})
    rows = read_csv(response, "vlan-plan")
    assert rows[0] == {
        "VLAN": "20", "Name": "'=1+2", "Devices": "50", "Growth": "10", "CIDR": "10.15.0.0/26",
        "Subnet mask": "255.255.255.192", "Gateway": "10.15.0.1", "First device": "10.15.0.2",
        "Last device": "10.15.0.62", "Broadcast": "10.15.0.63", "Spare hosts": "1",
    }
    assert [row["Name"] for row in rows[1:]] == [data["name"][0], "'+4", "'-3", "'@name"]


def test_vlan_plan_is_not_saved_and_duplicate_ids_stay_editable(client):
    data = {
        "network": "10.15.0.0/24", "vlan_id": ["1", "1"], "name": ["Lab 1", "Lab 2"],
        "devices": ["10", "50"], "export": "csv",
    }
    response = client.post("/networking/vlans/", data=data)
    assert response.mimetype == "text/html"
    assert "appears more than once" in response.text and 'value="Lab 2"' in response.text
    assert "Lab 2" not in client.get("/networking/vlans/").text


def test_malformed_vlan_request_rejected_instead_of_dropping_rows(client):
    response = client.post("/networking/vlans/", data={
        "network": "10.15.0.0/24", "vlan_id": ["1", "2"], "name": "Lab", "devices": ["10", "50"],
    })
    assert 'role="alert"' in response.text and 'id="network-results"' not in response.text


def test_network_form_size_limit(client):
    assert client.post("/networking/", data={"network": "1" * 65537}).status_code == 413
