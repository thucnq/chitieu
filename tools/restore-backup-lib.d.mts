export declare const TABLE_ORDER: readonly string[]
/** Table name -> NDJSON text; returns DELETE then INSERT statements. Throws on unknown tables or columns. */
export declare function buildRestoreSql(files: Record<string, string>): string[]
