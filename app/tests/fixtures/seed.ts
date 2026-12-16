// Los registros de la semilla no llevan id: seedState() se lo da a partir de su clave natural.
export type Seed<T> = Omit<T, "id">;
