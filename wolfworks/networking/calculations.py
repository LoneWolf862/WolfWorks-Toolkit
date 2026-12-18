"""IPv4 planning. Use integer offsets, even for a /0 or billions of child networks."""

from dataclasses import dataclass
from ipaddress import IPv4Address, IPv4Network, summarize_address_range


MAX_ADDRESSES = 1 << 32
MAX_VLANS = 64


def integer(value, label, low=1, high=MAX_ADDRESSES):
    raw = str(value).strip()
    if (not raw.isascii() or not raw.isdecimal() or len(raw) > 10
            or not low <= int(raw) <= high):
        raise ValueError(f"{label} must be a whole number from {low:,} to {high:,}.")
    return int(raw)


def parse_address(value):
    """Require an explicit prefix or contiguous netmask. Never infer a wildcard mask."""
    parts = value.strip().split("/") if "/" in value else value.split()
    if len(parts) != 2 or not all(part.strip() for part in parts):
        raise ValueError("Include an IPv4 address and prefix, such as 192.168.10.37/26.")
    host, mask = (part.strip() for part in parts)
    try:
        address = IPv4Address(host)
    except ValueError:
        raise ValueError("Enter four IPv4 octets from 0 to 255, such as 192.168.10.37.") from None
    if "." in mask:
        try:
            netmask = IPv4Address(mask)
        except ValueError:
            raise ValueError("Enter a dotted subnet mask, such as 255.255.255.192.") from None
        prefix = int(netmask).bit_count()
        if IPv4Network((0, prefix)).netmask != netmask:
            raise ValueError("Use a contiguous subnet mask, such as 255.255.255.192.")
    else:
        prefix = integer(mask, "Prefix length", 0, 32)
    return address, IPv4Network((address, prefix), strict=False)


@dataclass(frozen=True)
class Block:
    network: IPv4Network

    @property
    def first(self):
        if self.network.prefixlen >= 31:
            return self.network.network_address
        return self.network.network_address + 1

    @property
    def last(self):
        if self.network.prefixlen >= 31:
            return self.network.broadcast_address
        return self.network.broadcast_address - 1

    @property
    def broadcast(self):
        return self.network.broadcast_address if self.network.prefixlen < 31 else None

    @property
    def usable(self):
        return self.network.num_addresses - (2 if self.broadcast is not None else 0)

    def role(self, address):
        if self.network.prefixlen == 32:
            return "Host route"
        if self.network.prefixlen == 31:
            return "Point-to-point endpoint"
        if address == self.network.network_address:
            return "Network address"
        if address == self.broadcast:
            return "Broadcast address"
        return "Host address"


@dataclass(frozen=True)
class Split:
    parent: IPv4Network
    prefix: int
    requested: int

    @property
    def count(self):
        return 1 << (self.prefix - self.parent.prefixlen)

    @property
    def size(self):
        return 1 << (32 - self.prefix)

    def block(self, index):
        if not 0 <= index < self.count:
            raise ValueError("Choose a subnet within the parent network.")
        start = int(self.parent.network_address) + index * self.size
        return Block(IPv4Network((start, self.prefix)))


def split_network(parent, target):
    """A count is a minimum. An explicit /prefix specifies the exact child size."""
    target = str(target).strip()
    if target.startswith("/"):
        prefix = integer(target[1:], "New prefix", parent.prefixlen, 32)
        count = 1 << (prefix - parent.prefixlen)
    else:
        count = integer(target, "Subnet count", 1, parent.num_addresses)
        prefix = parent.prefixlen + (count - 1).bit_length()
    return Split(parent, prefix, count)


@dataclass(frozen=True)
class LanSize:
    devices: int
    growth: int
    gateway: bool
    prefix: int

    @property
    def required(self):
        return self.devices + self.growth + int(self.gateway)

    @property
    def size(self):
        return 1 << (32 - self.prefix)

    @property
    def spare(self):
        return self.size - 2 - self.required

    @property
    def mask(self):
        return IPv4Network((0, self.prefix)).netmask


def size_lan(devices, growth_percent=0, gateway=False):
    """Size a conventional LAN. Round extra devices up before reserving the gateway."""
    devices = integer(devices, "Device count", 1, MAX_ADDRESSES - 2)
    percent = integer(growth_percent, "Growth percentage", 0, 100)
    extra = (devices * percent + 99) // 100
    addresses = devices + extra + int(gateway) + 2
    if addresses > MAX_ADDRESSES:
        raise ValueError("The requested LAN exceeds the entire IPv4 address space.")
    return LanSize(devices, extra, gateway, 32 - (addresses - 1).bit_length())


@dataclass(frozen=True)
class Vlan:
    vlan_id: int
    name: str
    lan: LanSize
    block: Block


@dataclass(frozen=True)
class Plan:
    parent: IPv4Network
    vlans: list[Vlan]
    allocated: int

    @property
    def remaining(self):
        return self.parent.num_addresses - self.allocated

    @property
    def unused_networks(self):
        if not self.remaining:
            return []
        start = self.parent.network_address + self.allocated
        return list(summarize_address_range(start, self.parent.broadcast_address))


def plan_vlans(parent, rows, growth_percent=0):
    """Pack the largest subnets first so every subsequent block starts aligned."""
    if not 1 <= len(rows) <= MAX_VLANS:
        raise ValueError(f"Enter between 1 and {MAX_VLANS} VLANs.")
    requests = []
    seen = set()
    for i, (raw_id, name, devices) in enumerate(rows, 1):
        if not any(str(value).strip() for value in (raw_id, name, devices)):
            continue
        vlan_id = integer(raw_id, f"Row {i} VLAN ID", 1, 4094)
        if vlan_id in seen:
            raise ValueError(f"VLAN {vlan_id} appears more than once. Give each VLAN a unique ID.")
        seen.add(vlan_id)
        name = name.strip() or f"VLAN {vlan_id}"
        if len(name) > 60 or not name.isprintable():
            raise ValueError(f"VLAN {vlan_id} needs a single-line name of at most 60 characters.")
        try:
            lan = size_lan(devices, growth_percent, gateway=True)
        except ValueError as exc:
            raise ValueError(f"VLAN {vlan_id} — {exc}") from exc
        requests.append((vlan_id, name, lan))

    if not requests:
        raise ValueError("Enter at least one VLAN ID and device count.")
    required = sum(lan.size for _, _, lan in requests)
    if required > parent.num_addresses:
        minimum = 32 - (required - 1).bit_length()
        advice = (f"Use a /{minimum} or larger address block." if minimum >= 0
                  else "These VLANs exceed the IPv4 address space.")
        raise ValueError(
            f"These VLANs need {required:,} addresses. {parent} has "
            f"{parent.num_addresses:,}. {advice}"
        )

    cursor = int(parent.network_address)
    vlans = []
    for vlan_id, name, lan in sorted(requests, key=lambda row: row[2].prefix):
        block = Block(IPv4Network((cursor, lan.prefix)))
        vlans.append(Vlan(vlan_id, name, lan, block))
        cursor += lan.size
    return Plan(parent, vlans, required)
