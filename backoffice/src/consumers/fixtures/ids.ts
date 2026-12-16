/*
 * Identificadores de las semillas: UUID v4 fijos, para que no cambien entre recargas
 * ni en los tests. El código visible («ORG-0412») es el `code` de la organización; el
 * id (UUID) es lo que enruta y relaciona.
 */
export const organizationIds = {
  "ORG-0412": "7973966a-63d8-435a-bcd3-7a2da852d556",
  "ORG-0341": "f9c2627d-7971-424e-a9f7-1fea3b485967",
  "ORG-0377": "c1617665-0b7c-468f-bae7-5335cee667e1",
  "ORG-0326": "44cf2925-05a2-44ad-aaa8-9df37572f466",
  "ORG-0738": "b125a9ea-b44d-4cec-a7cc-a5f869667251",
  "ORG-0198": "f16ea9c7-c7b4-453f-b94c-6e90340b9692",
  "ORG-0466": "6f7a3e75-aa65-4d61-aa18-e1a1482061a7",
  "ORG-0749": "9e443c41-c862-4420-a5df-347ecb2b7aa0",
  "ORG-0731": "294db2fb-7366-4477-bf88-39a73fcfd507",
  "ORG-0484": "e2488de2-1d0b-4a1d-b1b0-8f80b959b8d7",
  "ORG-0742": "1c42f4ee-4d0f-40ff-93a7-6559d7e3352d",
  "ORG-0219": "421dd57b-6bf8-4a45-8120-1db09e42680f",
  "ORG-0726": "19428333-b59e-4012-829f-51a52b75d205",
  "ORG-0184": "79336f1d-86aa-4ab6-bab3-a68163550ecd",
} as const;

export const managerIds = {
  "Óscar Pita": "5b0f1f3e-6a1d-4c57-9d5e-0a3a2c8e7f10",
  "Sara Llorente": "8c2d9e44-1b7a-4f0e-a6b3-3d5f7e9a1c22",
} as const;

/* Ids de las personas de ejemplo. */
export const personIds = {
  jr: "0d41f139-7c61-44ad-a327-9a93a308cc95",
  jm: "e9c4db49-8f02-4ace-abba-042adaa96faf",
  js: "91f52d21-02bc-4fad-8678-05eb55d76122",
  jrp: "129ad410-e95e-4a4e-afc2-2b2ed36ba2c6",
  jp: "27dd037a-0dca-4367-b0ea-2ac6e291ec64",
  jv: "b207456f-6607-4275-a76d-ee3276f735c1",
} as const;

export type OrganizationCode = keyof typeof organizationIds;
