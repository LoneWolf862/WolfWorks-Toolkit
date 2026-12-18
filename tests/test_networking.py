from ipaddress import IPv4Address, IPv4Network

import pytest

from wolfworks.networking.calculations import (
    MAX_VLANS, Block, parse_address, plan_vlans, size_lan, split_network,
)


@pytest.mark.parametrize("text", [
    "192.168.1.78/26", "192.168.1.78 / 26", "192.168.1.78/255.255.255.192",
    " 192.168.1.78   255.255.255.192 ",
])
def test_address_keeps_host_and_normalizes_network(text):
    host, net = parse_address(text)
    assert str(host) == "192.168.1.78"
    assert str(net) == "192.168.1.64/26"
    assert str(net.hostmask) == "0.0.0.63"
    block = Block(net)
    assert block.role(host) == "Host address"
    assert block.role(net.network_address) == "Network address"
    assert block.role(net.broadcast_address) == "Broadcast address"
    assert str(block.first) == "192.168.1.65"
    assert str(block.last) == "192.168.1.126"
    assert str(block.broadcast) == "192.168.1.127"
    assert block.usable == 62


@pytest.mark.parametrize("text", [
    "", "192.168.1.78", "/24", "0/0", "10.0.1/24", "10.0.0.1/-1", "10.0.0.1/33",
    "10.0.0.1/24/26", "10.1.2.300/28", "10.0.0.1/255.0.255.0", "10.0.0.1/0.0.0.255",
    "10.0.0.1/255.255.255.999", "10.0.0.1/24.5", "2001:db8::/64", "10.1.2.3/" + "9" * 5000,
])
def test_invalid_address_or_mask(text):
    with pytest.raises(ValueError):
        parse_address(text)


def test_dotted_masks_and_usable_range_for_every_prefix():
    for prefix in range(33):
        expected = IPv4Network(f"203.0.113.143/{prefix}", strict=False)
        host, network = parse_address(f"203.0.113.143/{expected.netmask}")
        block = Block(network)
        assert host == IPv4Address("203.0.113.143")
        assert network == expected
        assert int(block.last) - int(block.first) + 1 == block.usable
        assert block.usable == 2 ** (32 - prefix) - (2 if prefix < 31 else 0)


@pytest.mark.parametrize("text, role, addresses", [
    ("10.0.0.0/31", "Point-to-point endpoint", 2),
    ("10.0.0.1/31", "Point-to-point endpoint", 2),
    ("255.255.255.255/32", "Host route", 1),
    ("0.0.0.0/32", "Host route", 1),
])
def test_special_prefixes(text, role, addresses):
    host, network = parse_address(text)
    block = Block(network)
    assert block.role(host) == role
    assert block.usable == addresses
    assert block.broadcast is None
    assert [block.first, block.last] == [network[0], network[-1]]


def test_equal_blocks_cover_parent_and_label_extra_capacity():
    parent = IPv4Network("10.0.12.0/24")
    split = split_network(parent, 3)
    assert split.requested == 3 and split.count == 4
    assert split.prefix == 26 and split.size == 64
    assert [split.block(i).network for i in range(4)] == list(parent.subnets(new_prefix=26))
    assert split_network(parent, "/28").count == 16
    assert split_network(parent, "1").block(0).network == parent
    with pytest.raises(ValueError):
        split.block(split.count)
    with pytest.raises(ValueError):
        split.block(-1)


@pytest.mark.parametrize("target", ["0", "1.5", "-2", "257", "/23", "/33", "/", "", "1e2"])
def test_invalid_split_target(target):
    with pytest.raises(ValueError):
        split_network(IPv4Network("10.1.0.0/24"), target)


@pytest.mark.parametrize("devices, growth, gateway, prefix, spare", [
    (1, 0, False, 30, 1),
    (2, 0, False, 30, 0),
    (2, 0, True, 29, 3),
    (50, 20, True, 26, 1),
    (51, 20, True, 25, 63),
    (62, 0, False, 26, 0),
    (63, 0, False, 25, 63),
    (127, 100, False, 24, 0),
    (254, 0, False, 24, 0),
    (255, 0, False, 23, 255),
    (4294967294, 0, False, 0, 0),
])
def test_smallest_conventional_lan(devices, growth, gateway, prefix, spare):
    lan = size_lan(devices, growth, gateway)
    assert lan.prefix == prefix
    assert lan.spare == spare
    assert lan.required + spare + 2 == lan.size
    assert lan.mask == IPv4Network((0, prefix)).netmask


@pytest.mark.parametrize("devices, growth", [
    (0, 0), (-1, 0), ("1.1", 0), ("", 0), (15, -1), (15, 101), (15, "2.5"), (4294967294, 1),
])
def test_invalid_lan_size(devices, growth):
    with pytest.raises(ValueError):
        size_lan(devices, growth)


def test_vlans_pack_largest_first_and_summarize_free_space():
    parent = IPv4Network("172.16.7.0/24")
    plan = plan_vlans(parent, [
        ("30", "Lab", "5"), ("", "", ""), ("40", "Guest", "50"), ("1", "", "20"),
    ])
    assert [(v.vlan_id, str(v.block.network)) for v in plan.vlans] == [
        (40, "172.16.7.0/26"), (1, "172.16.7.64/27"), (30, "172.16.7.96/29"),
    ]
    assert plan.vlans[1].name == "VLAN 1"
    assert plan.vlans[-1].lan.spare == 0
    assert plan.allocated == 104 and plan.remaining == 152
    assert list(map(str, plan.unused_networks)) == [
        "172.16.7.104/29", "172.16.7.112/28", "172.16.7.128/25",
    ]
    networks = [v.block.network for v in plan.vlans] + plan.unused_networks
    assert [ip for net in networks for ip in net] == list(parent)


def test_vlans_fit_exactly_after_growth_and_gateway():
    plan = plan_vlans(IPv4Network("255.255.255.128/25"), [
        ("4094", "Shop", "50"), ("2", "Lab", "50"),
    ], 20)
    assert plan.remaining == 0
    assert plan.unused_networks == []
    assert [v.vlan_id for v in plan.vlans] == [4094, 2]
    assert all(v.lan.required == 61 and v.lan.spare == 1 for v in plan.vlans)


@pytest.mark.parametrize("rows, problem", [
    ([], "between 1 and"),
    ([("", "", "")], "at least one"),
    ([("10", "Office", "5"), ("010", "Guest", "6")], "unique"),
    ([("0", "Reserved", "1")], "VLAN ID"),
    ([("4095", "Reserved", "1")], "VLAN ID"),
    ([("11", "x" * 61, "1")], "name"),
    ([("11", "two\nlines", "1")], "name"),
    ([("11", "Lab", "")], "VLAN 11"),
    ([("11", "Lab", "0")], "VLAN 11"),
    ([("1", "Lab", "1")] * (MAX_VLANS + 1), "between 1 and"),
    ([("1", "Lab", "125"), ("2", "Guest", "126")], "Use a /23"),
])
def test_vlan_validation(rows, problem):
    with pytest.raises(ValueError, match=problem):
        plan_vlans(IPv4Network("192.168.16.0/24"), rows)
