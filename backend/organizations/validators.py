"""Validaciones de datos legales. Porta `taxIdError` de app/src/consumers/legal.ts."""
import re


def normalize_tax_id(value: str) -> str:
    return re.sub(r"[ -]", "", value).upper()


def nif_error(value: str) -> str | None:
    tax_id = normalize_tax_id(value)
    if not tax_id:
        return "Indica el NIF de la entidad."
    if re.match(r"[KLMXYZ0-9]", tax_id):
        return "Este tipo de identificación necesita revisión: solo se admiten NIF de entidades."
    if not re.fullmatch(r"[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J]", tax_id):
        return "Indica un NIF de entidad de 9 caracteres, sin el prefijo ES."
    total = 0
    for index, digit in enumerate(int(c) for c in tax_id[1:8]):
        total += digit if index % 2 else sum(divmod(digit * 2, 10))
    control = (10 - total % 10) % 10
    expected = "JABCDEFGHI"[control] if tax_id[0] in "NPQRSW" else str(control)
    return None if tax_id[8] == expected else "El carácter de control no es válido para este tipo de entidad."
