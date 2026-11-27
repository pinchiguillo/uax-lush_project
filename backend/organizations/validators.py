"""Validaciones de datos legales. Porta `taxIdError` de app/src/consumers/legal.ts."""
import re


def normalize_tax_id(value: str) -> str:
    return re.sub(r"[ -]", "", value).upper()


def nif_error(value: str) -> str | None:
    tax_id = normalize_tax_id(value)
    if not tax_id:
        return "Enter the entity's tax ID."
    if re.match(r"[KLMXYZ0-9]", tax_id):
        return "This kind of ID needs a review; only entity tax IDs are accepted."
    if not re.fullmatch(r"[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J]", tax_id):
        return "Enter a 9-character entity tax ID, without the ES prefix."
    total = 0
    for index, digit in enumerate(int(c) for c in tax_id[1:8]):
        total += digit if index % 2 else sum(divmod(digit * 2, 10))
    control = (10 - total % 10) % 10
    expected = "JABCDEFGHI"[control] if tax_id[0] in "NPQRSW" else str(control)
    return None if tax_id[8] == expected else "The control character is not valid for this kind of entity."
