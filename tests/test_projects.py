"""Projects and the server-rendered catalog agree on where saving is available."""

import pytest


CALCULATORS = (
    "/plc/register-decoder/", "/electrical/unit-converter/",
    "/electrical/ohms-law/", "/electrical/voltage-divider/", "/electrical/adc-dac/",
    "/electrical/analog-scaling/", "/electrical/resistance/", "/electrical/clock-timing/",
    "/networking/", "/networking/subnets/", "/networking/hosts/", "/networking/vlans/",
    "/server-tools/", "/server-tools/ups-runtime/",
)


def test_projects_serves_a_local_workspace_and_a_fixed_catalog(client):
    assert 'href="/projects/"' in client.get("/").text
    page = client.get("/projects/")
    assert page.status_code == 200
    assert 'js/projects.mjs' in page.text
    assert 'id="project-workspace"' in page.text
    assert 'id="group-report"' in page.text and "data-report" in page.text
    assert 'id="save-calculation"' not in page.text
    catalog = page.text.split('id="calculator-catalog">')[1].split("</template>")[0]
    assert catalog.count("data-tool=") == len(CALCULATORS)
    assert catalog.count("data-local") == 2
    for path in CALCULATORS:
        assert f'href="{path}"' in catalog
    assert client.post("/projects/", data={"name": "private"}).status_code == 405


@pytest.mark.parametrize("path", CALCULATORS)
def test_calculator_has_one_save_action(client, path):
    html = client.get(path).text
    assert html.count('id="save-calculation"') == 1
    assert html.count('id="report-calculation"') == 1
    assert html.count('id="workspace-dialog"') == 1
    assert 'js/save_calculation.mjs' in html
    assert 'css/projects.css' in html


@pytest.mark.parametrize("path", [
    "/", "/electrical/", "/plc/", "/file-formats/", "/file-formats/json/",
    "/file-formats/csv/", "/file-formats/reference/", "/file-formats/compare/",
])
def test_editor_and_directory_inputs_stay_out_of_calculation_saves(client, path):
    html = client.get(path).text
    assert 'href="/projects/"' in html
    assert 'id="save-calculation"' not in html
    assert 'js/save_calculation.mjs' not in html
    assert 'id="workspace-dialog"' not in html
