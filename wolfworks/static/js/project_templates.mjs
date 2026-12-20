// Built-ins are editable copies of example inputs and readings. Never submit
// them to a calculator until the user explicitly opens one.
const projectId = "0".repeat(32);
const identifier = index => index.toString(16).padStart(32, "0");
const sample = (name, tool, fields, results) => ({name, tool, inputs: Object.entries(fields), results});
const ohms = (name, voltage, resistance, current, power) =>
    sample(name, "electrical.ohms_law", {voltage, current: "", resistance, power: ""},
        [["Current", current], ["Power", power]]);
const subnet = (name, network, block, hosts) =>
    sample(name, "networking.index", {network}, [["Network", block], ["Usable addresses", hosts]]);
const scale = (name, value, min, max, unit, low, high, engineering, output) =>
    sample(name, "electrical.analog_scaling", {
        direction: "signal_to_engineering", value_to_convert: value, signal_min: min,
        signal_max: max, signal_unit: unit, engineering_min: low, engineering_max: high,
        engineering_unit: engineering,
    }, [["Engineering Value", output]]);

function starter(name, notes, calculations, lists = []) {
    return {
        type: "wolfworks.workspace", version: 2,
        projects: [{id: projectId, name, notes}],
        calculations: calculations.map((c, index) => ({...c, projectId, id: identifier(index + 1),
            notes: "Example inputs. Check against your equipment and recalculate.", updated: Date.now()})),
        lists: lists.map((list, index) => ({...list, projectId, version: 1, id: identifier(calculations.length + index + 1)})),
    };
}

export function builtins() {
    return [
        starter("Ball and plate controller", "Example two-axis trainer. Verify channel assignments, polarity and travel before use.", [
            scale("X position at center", "5", "0", "10", "V", "-150", "150", "mm", "0 mm"),
            ohms("24 V indicator load", "24", "1200", "20 mA", "480 mW"),
            subnet("Controller LAN", "192.168.10.5/28", "192.168.10.0/28", "14"),
        ], [{name: "Controller I/O", points: ["X", "Y"].flatMap((axis, i) => [
            {tag_name: axis + "_Position", io_type: "AI", address: "Local:1:I.Ch" + i + "Data",
                description: axis + " position feedback", signal_min: 0, signal_max: 10, signal_unit: "V",
                engineering_min: -150, engineering_max: 150, engineering_unit: "mm"},
            {tag_name: axis + "_Angle", io_type: "AO", address: "Local:2:O.Ch" + i + "Data",
                description: axis + " angle command", signal_min: -1.5, signal_max: 1.5, signal_unit: "V",
                engineering_min: 45, engineering_max: -45, engineering_unit: "°"},
        ])}]),
        starter("Network closet", "Example server and management subnet. Replace the example loads and address range.", [
            subnet("Management network", "10.20.0.1/26", "10.20.0.0/26", "62"),
            sample("Equipment power", "servertools.index", {name: "Server", quantity: "1", watts: "180", peak: "300", hours: "24",
                voltage: "120", circuit_amps: "20", power_factor: "1", limit_percent: "80", headroom: "20", rate: "0.12"},
            [["Planned current", "3.00 A"], ["Planned power", "360 W"]]),
        ]),
        starter("4–20 mA sensor interface", "Example pressure loop with a 250 Ω shunt. Check transmitter range and input limits.", [
            scale("Pressure at half span", "12", "4", "20", "mA", "0", "100", "psi", "50 psi"),
            sample("Shunt at full scale", "electrical.ohms_law", {voltage: "", current: "20 mA", resistance: "250", power: ""},
                [["Voltage", "5 V"], ["Power", "100 mW"]]),
        ], [{name: "Pressure loop", points: [{tag_name: "Pressure", io_type: "AI", address: "Local:1:I.Ch0Data",
            signal_min: 4, signal_max: 20, signal_unit: "mA", engineering_min: 0, engineering_max: 100, engineering_unit: "psi"}]}]),
    ];
}
