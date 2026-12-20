# WolfWorks Engineering Toolkit

A modular, browser-based collection of engineering calculators, industrial automation utilities, and developer reference tools. Built with **Python and Flask**, WolfWorks Toolkit is intended to make frequently used engineering calculations and configuration tasks accessible from one place.

**Live application:** https://tools.wolfworks.tech  
**Source repository:** https://github.com/LoneWolf862/WolfWorks-Toolkit  
**Status:** The features below describe this checkout. The public site may run an earlier revision.

> **Project scope:** This is an evolving engineering toolkit, not a completed suite of every planned utility. Some listed tools are planned rather than implemented; see [Future Work](#future-work).

## Features

### Finding and using tools

- Browse 19 tools by category. Press `/` or `Ctrl+K` (`Cmd+K` on Mac) to search. On directory pages, search filters the current list. Inside a tool, search opens the full catalog. Press Enter to open a match or Escape to dismiss search.
- Star a tool to add it to **Favorites**. **Recently used** lists the last eight different tools and has a **Clear history** button. These lists store tool identifiers in this browser. They exclude URLs, input values and file contents.
- Use the top navigation to switch categories or open **Toolkit** for All tools, Favorites and Recently used. On a phone, open the menu at the top right. The theme button switches between Dark, Light and System. Dark is the default and the browser remembers your choice.
- Use the copy icons beside results to copy a displayed value with its units. If clipboard access is unavailable, the tool selects the text for manual copying.
- Electrical calculators with **Update results as I type** send complete inputs to Flask as you type. Turn it off to calculate manually. **Use example** loads sample inputs and calculates them. Analog scaling previews run locally until you choose **Scale Value**. The unit converter and register decoder run entirely in the browser.
- Expand **How it’s calculated** below a result to see the method and the values used. Displayed intermediate values may be rounded.
- Networking, rack power and UPS forms default to manual submission. Enabling **Live updates** sends the current form and subsequent valid edits to the server for calculation on that page. Opening a rack plan switches back to manual mode for review.

### Saved calculations and projects

- Choose **Save calculation** on a valid result in any of the 14 calculators. Name it, add optional notes and choose a project, create one or leave it **Unfiled**. Wait for live results or calculate again after changing inputs.
- Open **Projects** in the top navigation to search saved calculations by name, notes, project or tool. Expand a row to inspect the original inputs and key readings, edit the name or notes, move it, duplicate it or delete it. Select two calculations from the same tool to compare their saved values side by side. Highlighting compares the displayed text, so different units or formatting can show as changes.
- Select **Open** to recalculate with the current tool. The register decoder, unit converter and offline analog preview reopen locally. Other calculations send inputs to Flask, including any equipment names or network values in the form. Project names, calculation titles and notes stay in the browser. Choose **Save changes** to update the original or **Save as new** to keep both versions.
- Use **New project** to group PLC I/O lists with electrical calculations, network plans and server equipment. Use **Add I/O list** to start one in the selected project. Find lists by tag, address or description and use **Edit or move** to reassign one. Deleting a project moves its calculations and lists to **Unfiled**. File editor contents are excluded.
- Choose **Templates** to start from a ball and plate controller, network closet or 4–20 mA sensor interface. Check all example inputs against your equipment. **Save as template** keeps an independent copy of a project's notes, calculations and lists for reuse. Deleting a template leaves its copies intact.
- Existing browser-local PLC lists appear in **Unfiled**, even when a project has the same name. Opening the page leaves both original stores untouched. The first successful save combines the records and verifies the written workspace before removing the previous PLC key. Use **Download old PLC data** before that save for a separate copy. If an older copy cannot be combined, it remains separate and a warning appears.

### Backups and offline access

- **Back up everything** on Projects downloads one version 2 `.wolfworks.json` file including templates, saved calculations and I/O lists. **Export JSON** saves the selected project or **Unfiled**. Search filters affect the report only. Check that the file finished downloading before clearing site data or switching devices.
- **Import JSON** previews the contents before adding copies with new identifiers and numbered names where needed. It accepts workspace backups, version 1 calculation backups, PLC list downloads and individual `.plc.json` files. Imported readings are snapshots. Review unfamiliar inputs before opening them. The workspace limit is 4 MiB with a 2 MiB limit per I/O list, subject to available browser storage.
- Open **Toolkit → Offline access** while connected, then choose **Enable offline access**. Wait for the ready message. For a shortcut, use **Install app** or **Add to Home Screen** where supported. Downloads require HTTPS or localhost.
- Offline tools include Projects, templates, reports, backups, PLC I/O, register decoding, unit conversion, the analog scaling preview, JSON and CSV editors and the file format reference. Reconnect to run server calculations or compare file formats.
- The service worker downloads a fixed set of anonymous blank pages and static assets. It never saves form submissions, personal results or exports. **Remove downloads** leaves projects intact. Clearing site data or ending a private session can erase both.

### Reports and privacy

- On a calculator, select **PDF report** for the current inputs, results, calculation steps and available schematics or UPS curve. On **Projects**, expand one calculation for its report or use the group report for all visible calculations and I/O lists. Clear search to include the whole project. Lists include assignments and five-point calibration references with blank measured values for each analog channel. The comparison checkboxes only control **Compare**.
- Project reports use saved readings without submitting or recalculating them. Open a calculation first to include its current working. Review the title, assumptions and notes, then select **Print / Save PDF** and choose **Save as PDF** in the browser. Report edits leave saved data unchanged.
- The public routes do not read or write the legacy PLC database. Flask handles submissions for the current request and marks ordinary dynamic responses `private, no-store`. The offline installer can download allowlisted blank pages with a special header and no credentials. The local editors, decoder and converter block form submissions and network fetches. The Projects page permits same-site forms so you can explicitly reopen a server calculation.
- Use separate browser profiles on shared computers. Saved data is scoped to the site and browser profile. Anyone using that profile can see those saves. Exported reports and backups are ordinary files, so choose a private download location.

### Electrical engineering

- **Engineering Unit Converter** covers 20 quantities, including electrical values, pressure, torque, volume flow and temperature. Use **Temperature difference** for changes in temperature. **Swap units** uses the converted value as the new input.

- **Ohm's Law:** Calculate voltage, current, resistance, and power from applicable inputs.
- **Voltage divider:** Calculate divider output from source voltage and resistors.
- **Series/parallel resistance:** Determine equivalent resistance for common resistor networks. Enter values like `470`, `4.7kΩ` and `1M` separated by spaces, commas or newlines. Lowercase `m` means milli. SI prefixes also work in Ohm’s Law and Voltage Divider.
- **ADC/DAC calculations:** Convert between voltage and digital codes at 1–32 bits using an endpoint-inclusive range.
- **Industrial analog scaling** converts between engineering units and signal ranges such as 4–20 mA. A live table shows the endpoints, midpoint and quarter points as you edit the ranges.
- **Digital clock and timing:** Calculate frequency, period, divider, timer, PWM, and UART timing quantities. Divider, PWM and UART modes choose the integer divisor with the smallest output frequency error. Ties use the lower output frequency.

### PLC and industrial automation

- **Register Decoder** converts 16-, 32- and 64-bit values between hex, binary, decimal words, signed and unsigned integers and IEEE 754 floating point (32/64 bits). Choose the wire byte order or toggle an individual bit. Wire words are unsigned 16-bit decimal values in transmission order.
- In **I/O Configurator**, download **CSV template** for example digital and analog rows. Import UTF-8 CSV or TSV up to 2 MiB. Use `tag_name`, `io_type` and `address` plus an optional `description`. AI and AO rows also require `signal_min`, `signal_max`, `signal_unit`, `engineering_min`, `engineering_max` and `engineering_unit`. Leave range fields empty for digital points.
- CSV import validates the entire list before asking you to name a new list. Repeated tags or addresses are rejected. **Export CSV** includes saved points and prefixes formula-like cells with an apostrophe for spreadsheets.
- Create, rename and switch between I/O lists. Select **Project** to move a list or create a project. Add, edit and remove DI, DO, AI and AO tags. Tag names and addresses are unique within each list, ignoring case.
- Choose **Scale** on a saved AI or AO point to open the calculator in a separate tab. Inputs start with signal-to-engineering conversion and outputs start in reverse. Edits in the calculator leave the saved point unchanged.
- The shortcut uses a browser URL fragment with the I/O type, limits, units and an optional project ID to suggest where to save. The calculator clears the fragment after reading it. **Scale Value** submits the conversion direction, value, ranges and units to Flask. Project names, tag names, descriptions and PLC addresses stay in the browser.
- Project data stays in local storage for the current browser profile and site origin. Other people using that profile can see it. Clearing site data or ending a private browsing session can remove it.
- Use **Export JSON** in the PLC editor to back up just the selected list. **Import JSON** adds a copy to the selected project, numbering any matching names. The editor accepts version 1 PLC files up to 2 MiB. Use Projects for a complete backup.
- If storage is unavailable, the editor warns you when work is temporary or a save fails. Export before leaving a temporary session. Reload a stale tab before making further edits.

### Server and rack power planning

Use **Rack Power** to estimate demand on one single-phase AC circuit. Edit the example or choose **Start empty**. Add up to 64 equipment groups. Enter the quantity, typical wall watts per unit, optional peak watts per unit and hours per day. A blank peak uses the typical draw.

- **Circuit load** assumes all devices can run together. Headroom adds a reserve to the combined peak. The planner compares that total with both your chosen target and the circuit's full rating. Change the voltage, rating, target, power factor and headroom to match your plan.
- **Current** uses watts divided by voltage and power factor. Compare 120, 208, 230 and 240 V alongside a custom supply voltage, with the same load and power factor at each voltage.
- **Operating cost** uses typical wall power and each group's run hours. The estimate assumes zero draw outside those hours, a flat USD rate per kWh and a 365-day year. An average month is one twelfth of the year. Headroom adds no energy costs.
- **Heat output** assumes that all wall power becomes heat in the room. Allow for power delivered elsewhere, such as PoE loads in another room.

The example totals 750 W typical and 1,330 W peak. Adding 20% headroom gives 1,596 W, or 14.00 A at 120 V and a power factor of 0.95. The operating schedule uses 14 kWh/day, averaging $51.10 per month at $0.12/kWh. These are editable example values. The planner excludes inrush, other circuits and electrical code checks.

**Calculate plan** and **Save JSON** send the form values to Flask for processing. The server does not store rack plans. **Save calculation** keeps a local snapshot in Projects. **Open plan** reads a version 1 `.rack.json` file up to 128 KiB in the browser. Review the inputs and calculate again before saving or printing. A rejected file leaves the current list intact.

### UPS runtime

Open **UPS Runtime Estimator** directly or select **Estimate UPS runtime** on a calculated rack. The shortcut posts typical watts, peak watts, power factor and headroom to a new tab. Equipment names and rates stay in the rack planner. Edit the load totals if only some devices receive backup power. The UPS settings are separate from the rack JSON file. Print the results to keep a copy.

- **Manufacturer examples** use the [Eaton 9PX 1–3 kVA runtime charts](https://www.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/backup-power-ups/eaton-9px-ups/eaton-9px-1-3k-timecurrentcurves-en.pdf#page=3), pages 3–6. Select the 1500 or 2200 model with its internal battery or with one additional battery module. Match the exact model and battery configuration before using a curve.
- **Custom runtime table** accepts 2–32 pairs of watts and minutes, one per line. Paste columns separated by a comma, tab or space, without headers, thousands separators or unit labels. The estimator orders the rows by watts and rejects duplicate loads and increasing runtimes. It linearly interpolates between adjacent points and withholds estimates outside the data range.
- **Usable battery energy** estimates minutes as `60 × usable Wh × (net efficiency ÷ 100) ÷ load watts`. Use 100% for watt-hours already measured at the AC output. This approximation assumes the same deliverable energy at both loads. Prefer measured curves when available.

The estimator checks both output watts and VA at the specified load power factor. It reports an overload instead of estimating runtime for that load. Headroom only affects the sizing check. The optional reduction scales runtime before deducting the shutdown reserve. For example, the default 750 W load falls between 660 W at 19 minutes and 880 W at 13.5 minutes. This gives 16.75 minutes, leaving 11.75 minutes after reserving five for shutdown.

These estimates assume a steady load. Battery condition, temperature, state of charge and load changes affect actual performance. Verify shutdown behavior on the installed equipment.

### Networking

All four tools use IPv4. Flask computes each request without saving the submitted data or contacting any devices. Use example data if you cannot share an address plan with the server.

- **IPv4 & CIDR Analyzer** accepts an address with a prefix or contiguous dotted mask, such as `192.168.10.37/26` or `192.168.10.37 255.255.255.192`. See the network, masks, host range, broadcast, address counts and network/host bits. A `/31` represents two point-to-point endpoints, and a `/32` represents a single host route.
- **Subnet Splitter** takes a minimum count or an exact child prefix. Requesting three equal subnets in a `/24` gives four `/26` blocks with one marked spare. Results use 16 rows per page. A CSV contains all rows through 4,096 blocks. For larger splits, the download covers only the selected page.
- **Host Sizing** finds the smallest conventional LAN for a device count. It reserves the network and broadcast addresses and can reserve a gateway too. An optional parent network checks the fit and shows the first possible subnet.
- **VLAN Planner** fits up to 64 VLANs into an empty parent network. Each needs a unique ID from 1 to 4094 and a device count excluding the gateway. The planner allocates the largest blocks first, reserves the first usable address in each for its gateway, lists unallocated space and exports the plan as CSV. Check for existing allocations before use.

Both sizing tools accept 0–100% growth. Extra devices round up before adding the gateway. For example, 50 devices plus 20% growth and one gateway need 61 usable addresses. A `/26` leaves one spare.

### File formats and data tools

Paste text, drag a file into an editor or use **Open file**. Both editors run in the browser. File contents stay in the tab and the toolkit does not save them. Use **Copy output** or **Download** before leaving. Small inputs update automatically. For longer inputs, use the action button or Ctrl+Enter (Command+Enter on macOS).

- **JSON Validator & Formatter** checks strict JSON and points to syntax errors by line and column. Choose two spaces, four spaces, tabs or minified output. It preserves key order, repeated keys, string escapes and numeric tokens, including IDs larger than a JavaScript safe integer. Repeated keys trigger a warning.
- **CSV / TSV Inspector** detects commas, tabs or semicolons. Override the separator when needed. The preview shows 25 data rows per page, highlights missing cells and counts blank cells. Double quotes enclose multi-line cells and cells containing a separator. Write two double quotes for a literal quote inside a quoted cell.
- **Table conversion** exports all rows to CSV or TSV with CRLF record separators. Cells that resemble spreadsheet formulas get a leading apostrophe by default. The editor flags these cells and offers an option to preserve the original text. Review untrusted data before opening it in a spreadsheet.
- **JSON export from a table** keeps values as strings to preserve IDs like `001`. With headers enabled, every row must match a set of unique, nonblank column names. Turn headers off to export arrays of cells, including the first row and rows of different lengths.
- **Compare File Formats** shows two formats side by side with practical uses, trade-offs and an optional differences-only view. The selected pair and filter are in the URL. The reference catalog covers **JSON, JSONC, YAML, XML, CSV, TSV, INI, TOML, SQLite, XLSX, NBT and REG**.

The editors accept up to 2 MiB of UTF-8 input and produce up to 8 MiB of output. JSON nesting is limited to 128 levels. Tables allow up to 50,000 rows including headers, 256 columns and 250,000 cells. The preview shortens long cells without trimming the export.

## Instructions for Build and Use

### Requirements

- **Python 3.12+** (developed with Python 3.12 on Windows; deployed with Python 3.13 on Linux).
- **Git** to clone the repository.
- A modern web browser with JavaScript enabled for the file editors, PLC editor, search, signal presets, timing controls, prefix slider, rack plan import and editing equipment or VLAN rows.
- Node.js 22+ for JavaScript tests only. No npm install or frontend build is needed.
- Python packages from `requirements.txt`.

### Install and run locally

1. Clone the public repository and enter its directory:

   ```bash
   git clone https://github.com/LoneWolf862/WolfWorks-Toolkit.git
   cd WolfWorks-Toolkit
   ```

2. Create and activate a virtual environment:

   **Windows (Command Prompt):**
   ```cmd
   py -m venv .venv
   .venv\Scripts\activate
   ```

   **Linux/macOS:**
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

3. Install dependencies:

   ```bash
   python -m pip install -r requirements.txt
   ```

4. Initialize or update the local database schema:

   ```bash
   python -m flask --app run.py db upgrade
   ```

5. Start the development server:

   ```bash
   python run.py
   ```

6. Open **http://127.0.0.1:5000/** in your browser.

> **Important:** `python run.py` enables Flask debug mode and is intended **only for local development**. Do not expose this debug server to the public internet. The production deployment uses Gunicorn behind a reverse proxy.

### Instructions for using the software

1. Open the local URL above, or visit the hosted application.
2. Choose any tool directly on the home page. Press `/` to focus search and type a keyword such as `PWM`, `4-20 mA` or `JSON`. Press Enter to open a single match.
3. Enter the required values, select units or modes, and submit the form to calculate a result.
4. Use **PLC** for I/O planning. Save each point before exporting. The editor does not communicate with PLC hardware.
5. Choose **Networking** to analyze a subnet, divide address space, size a LAN or plan VLANs. Each tab starts with an editable example.
6. Choose **File Formats** to validate JSON, inspect or convert a table, compare formats or browse the reference catalog.
7. Choose **Rack Power** to enter a rack inventory and circuit settings. Select **Calculate plan** to compare loads and costs, then save the plan as JSON or print the results.
8. Choose **Estimate UPS runtime** on the results or search for `UPS` on the home page. Select a data source, enter the time needed for shutdown and choose **Estimate runtime**.

### Running tests

With the virtual environment active, run the Python and JavaScript tests from the repository root.

```bash
python -m pytest
node --test tests/*.test.mjs
```

### Legacy PLC data

Earlier releases used one shared SQLite table. This version serves the PLC editor with a GET request and removes the shared write and record-editing routes. No data migration is required for the change. The historical model and Flask-Migrate revisions remain available. Do not assign the old list to a public visitor.

1. Back up `instance/wolfworks.db` privately before updating an older installation. Keep database files and exports outside the web root and out of Git.
2. To recover the old I/O list, run the following from a private server shell with the correct database configured. Choose a new path outside the repository in a directory you control.

   ```bash
   python -m flask --app run.py plc export-legacy /private/path/legacy.plc.json
   ```

3. The command reads all legacy points, omits database IDs and refuses to overwrite an existing file. Review the file privately before importing it into a trusted browser. Resolve any case-insensitive duplicates or invalid values from the old list and split oversized files before import.
4. After rollout, check that the public PLC page starts empty in a fresh browser profile. Ensure the web server serves both `.js` and `.mjs` as JavaScript and does not cache old PLC pages.

### Updating an existing installation

```bash
git pull origin main
python -m pip install -r requirements.txt
python -m flask --app run.py db upgrade
python -m pytest
```

Restart the application's process or service **only after** verifying the update. The hosted instance uses a systemd-managed Gunicorn service; the reverse proxy and TLS configuration are managed separately from this repository.

## Development Environment

The project was developed and tested on **Windows** and **Linux**, using a Python virtual environment and Git/GitHub version control.

Primary technologies:

| Technology | Version / role |
| --- | --- |
| Python | 3.12 (Windows development); 3.13 (Linux deployment) |
| Flask | 3.1.3 — web framework |
| Jinja2 | 3.1.6 — HTML templating |
| Flask-SQLAlchemy | 3.1.1 — database integration |
| SQLAlchemy | 2.0.54 — ORM/database layer |
| Flask-Migrate | 4.1.0 — schema migrations |
| Alembic | 1.20.0 — migration engine |
| pytest | 9.1.1 — automated tests |
| Gunicorn | 26.2.0 — production WSGI server (Linux) |
| HTML/CSS/JavaScript | Web interface and browser-side behavior |
| SQLite | Legacy PLC database and migration support |
| Git / GitHub | Version control and public source hosting |

All pinned Python package versions, including indirect dependencies, are recorded in **`requirements.txt`**, which is the authoritative installation list.

## Project Structure

```text
WolfWorks-Toolkit/
├── run.py                    # Flask application entry point
├── requirements.txt          # Python dependencies
├── migrations/               # Database schema migration history
├── tests/                    # Python and JavaScript tests
└── wolfworks/
    ├── __init__.py           # Application factory and blueprint registration
    ├── core/                 # Core site routes
    ├── electrical/           # Electrical and timing calculators
    ├── plc/                  # PLC I/O tools and data handling
    ├── servertools/          # Rack power, operating costs, heat and UPS runtime
    ├── networking/           # IPv4 analysis, subnet sizing, splitting and VLAN plans
    ├── file_formats/         # Format catalog and routes
    ├── templates/            # Jinja2 HTML templates
    └── static/               # CSS, JavaScript, and static assets
```

The application uses **Flask blueprints** to keep tool families separate and make new tools easier to add without rewriting the rest of the site.

## Architecture and Deployment

The browser sends calculator requests through the reverse proxy to Gunicorn and Flask. Flask renders the results with Jinja. The PLC, JSON and delimited text editors run in the browser after the page and static files load.

The public instance is hosted on a Linux server and runs behind **Nginx** with HTTPS. **Gunicorn** serves the Flask application, and **systemd** manages its process. Hosting configuration, server credentials, DNS, and private database data are not part of this public source repository.

This architecture separates development from deployment and permits testing changes locally before publishing them.

## Quality and Testing

- pytest covers calculator logic, invalid inputs, navigation, format references, legacy PLC route isolation and private export.
- Networking tests cover all IPv4 prefix lengths, sizing boundaries, allocation order, spare address space, pagination and CSV exports.
- Rack power tests cover schedules, decimal rates, heat, voltage comparisons, circuit thresholds, form validation and JSON export.
- UPS tests cover the rack transfer, data points, interpolation, energy conversion, independent watt and VA limits, runtime reductions and shutdown shortfalls.
- File tool tests cover all ordered pairs in the catalog, editor request restrictions, JSON syntax and number preservation, quoted fields, missing columns, formula warnings and conversion limits.
- Node's built-in test runner covers local projects, duplicate detection, analog ranges, calculator transfers, editing, import, stale tabs and storage failures.
- For a browser smoke test, create a project from a template, edit a tag, reload and preview the report. Export the workspace and check a separate browser profile is empty before restoring it there. Enable offline access, disconnect, open Projects and edit a list. Remove downloads and confirm saved items remain. Check navigation and tables at phone width.

**Limitations:** Passing tests does not mean all planned features exist or that every edge case has been exercised. Engineering results should be independently verified before use in safety-critical or production control systems.

## Useful Websites to Learn More

Resources useful for developing and maintaining this project:

- [Flask Documentation](https://flask.palletsprojects.com/) — routing, blueprints, request handling, and application factories.
- [Jinja Documentation](https://jinja.palletsprojects.com/) — template inheritance and dynamic HTML.
- [Flask-SQLAlchemy Documentation](https://flask-sqlalchemy.readthedocs.io/) — database models and sessions.
- [Flask-Migrate Documentation](https://flask-migrate.readthedocs.io/) — database migration workflow.
- [pytest Documentation](https://docs.pytest.org/) — automated Python testing.
- [Python Documentation](https://docs.python.org/3/) — language and standard library reference.
- [Eaton UPS Fundamentals Handbook](https://www.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/backup-power-ups/eaton-ups-fundamentals-handbook-en-us-2025.pdf#page=16) covers real power, apparent power and power factor.
- [Schneider Electric](https://blog.se.com/infrastructure-and-grid/power-management-metering-monitoring-power-quality/2015/02/20/watts-vs-va-whats-difference-anyway/) explains why both UPS output limits matter. [Victron Energy](https://www.victronenergy.com/media/pg/BMV-702/en/battery-capacity-and-peukert-exponent.html) explains how discharge rate affects usable battery capacity.
- [U.S. Department of Energy](https://www1.eere.energy.gov/education/pdfs/basics_intermediateenergyinfobook.pdf#page=42) explains energy use in kilowatt-hours. [NIST SP 811](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=200349#page=73) lists unit conversions for heat and power.
- [JSON syntax](https://www.rfc-editor.org/rfc/rfc8259.html) and [CSV quoting](https://www.rfc-editor.org/rfc/rfc4180.html) describe the text formats used by the editors.
- [OWASP CSV Injection](https://owasp.org/www-community/attacks/CSV_Injection) discusses spreadsheet import risks and the limits of prefixing formula-like cells.
- [Git Documentation](https://git-scm.com/doc) — version control.
- [Gunicorn Documentation](https://docs.gunicorn.org/) — production Python application serving.

## Future Work

- [x] Add PLC CSV import/export.
- [ ] Add example files and links between related formats in the catalog.
- [x] Organize the tool directory, add keyboard search and filter the file format reference.
- [ ] Expand automated tests and validate additional edge cases.
- [x] Add theme controls, responsive navigation and mobile layouts for the tool workspaces.
- [x] Save, organize, compare and back up calculations in browser-local projects.
- [x] Combine project reports, PLC lists and templates, and offer offline access to local tools.
- [ ] Continue adding engineering and automation tools as independent modules.

## Project Notes

This project began as a CSE 310 Applied Programming module and is intended to continue as an independently maintained engineering resource. Its modular structure is deliberate: new utilities can be added without combining unrelated projects into one codebase.

**Disclaimer:** Calculators and reference material are educational and productivity aids. Verify values, units, assumptions, and relevant engineering standards before relying on outputs for physical systems.
