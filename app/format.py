from decimal import ROUND_HALF_UP, Decimal


def rupiah(n: int) -> str:
    return "Rp" + f"{int(n):,}".replace(",", ".")


def angka(d) -> str:
    """10.000 -> '10', 2.500 -> '2,5'"""
    s = f"{Decimal(d):f}"
    return (s.rstrip("0").rstrip(".") if "." in s else s).replace(".", ",")


def bulat(d) -> int:
    """Pembulatan ke rupiah terdekat, 0,5 ke atas."""
    return int(Decimal(d).quantize(Decimal(1), ROUND_HALF_UP))
