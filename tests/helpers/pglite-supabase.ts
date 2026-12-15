import type { PGlite } from "@electric-sql/pglite";

/**
 * Een klein stukje Supabase-client bovenop PGlite.
 *
 * Genoeg om bibliotheekcode die createServiceSupabase gebruikt tegen de echte
 * migraties te laten draaien: select (met count en head), eq, not is null,
 * in, ilike, order, limit, maybeSingle, single, insert, upsert (met
 * ignoreDuplicates), update en delete.
 *
 * Ingesloten tabellen zoals "organizations ( name )" worden niet opgehaald;
 * dat veld komt als null terug. Gebruik het dus alleen voor code waarvan het
 * getoetste gedrag daar niet van afhangt.
 */

type Filter = { sql: string; waarden: unknown[] };

interface Embed {
  sleutel: string;
  tabel: string;
  fk: string | null;
  kolommen: string;
}

function kolommen(select: string): { lijst: string; embeds: Embed[] } {
  const embeds: Embed[] = [];
  const zonder = select.replace(
    /(?:(\w+):)?(\w+)(?:!(\w+))?\s*\(([^)]*)\)/g,
    (_heel, alias: string | undefined, tabel: string, fk: string | undefined, cols: string) => {
      embeds.push({ sleutel: alias ?? tabel, tabel, fk: fk ?? null, kolommen: cols });
      return "";
    },
  );
  const delen = zonder
    .split(",")
    .map((deel) => deel.trim())
    .filter(Boolean);
  return { lijst: delen.length === 0 ? "*" : delen.map((d) => (d === "*" ? "*" : `"${d}"`)).join(", "), embeds };
}

/**
 * Welke kolom in de brontabel naar de ingesloten tabel wijst.
 *
 * Eerst de naam van de foreign key als die erbij staat. Anders de enkelvoudige
 * tabelnaam met _id, en als die kolom niet bestaat dezelfde zonder het
 * gedeelde voorvoegsel: enrollment_groups vanuit enrollment_participants
 * wordt dan group_id.
 */
function fkKolom(bron: string, embed: Embed, kolommenVanBron?: Set<string>): string {
  if (embed.fk) {
    const prefix = `${bron}_`;
    if (embed.fk.startsWith(prefix) && embed.fk.endsWith("_fkey")) return embed.fk.slice(prefix.length, -"_fkey".length);
  }
  const enkelvoud = embed.tabel.replace(/s$/, "");
  const standaard = `${enkelvoud}_id`;
  if (!kolommenVanBron || kolommenVanBron.has(standaard)) return standaard;
  const voorvoegsel = bron.split("_")[0];
  const zonder = enkelvoud.startsWith(`${voorvoegsel}_`) ? `${enkelvoud.slice(voorvoegsel.length + 1)}_id` : standaard;
  return kolommenVanBron.has(zonder) ? zonder : standaard;
}

/**
 * Bij een-op-veel staat de verwijzing in de andere tabel: enrollment_choices
 * heeft participant_id voor enrollment_participants. Alleen als deze tabel
 * zelf geen kolom heeft die naar de andere wijst.
 */
async function terugKolom(
  db: PGlite,
  bron: string,
  embed: Embed,
  kolommenVanBron?: Set<string>,
): Promise<string | null> {
  if (!kolommenVanBron || kolommenVanBron.has(fkKolom(bron, embed, kolommenVanBron))) return null;
  const doelKolommen = await kolommenVan(db, embed.tabel);
  const enkelvoud = bron.replace(/s$/, "");
  const voorvoegsel = bron.split("_")[0];
  const kandidaten = [`${enkelvoud}_id`, enkelvoud.startsWith(`${voorvoegsel}_`) ? `${enkelvoud.slice(voorvoegsel.length + 1)}_id` : ""];
  return kandidaten.find((k) => k && doelKolommen.has(k)) ?? null;
}

const kolomCache = new WeakMap<PGlite, Map<string, Set<string>>>();
async function kolommenVan(db: PGlite, tabel: string): Promise<Set<string>> {
  let perDb = kolomCache.get(db);
  if (!perDb) {
    perDb = new Map();
    kolomCache.set(db, perDb);
  }
  const bekend = perDb.get(tabel);
  if (bekend) return bekend;
  const r = await db.query<{ column_name: string }>(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1",
    [tabel],
  );
  const set = new Set(r.rows.map((rij) => rij.column_name));
  perDb.set(tabel, set);
  return set;
}

class Vraag
  implements PromiseLike<{ data: unknown; error: { message: string; code?: string } | null; count: number | null }>
{
  private soort: "select" | "insert" | "update" | "delete" = "select";
  private cols = "*";
  private embeds: Embed[] = [];
  private telling = false;
  private alleenTellen = false;
  private filters: Filter[] = [];
  private volgorde: string[] = [];
  private maximum: number | null = null;
  private enkel: "maybe" | "single" | null = null;
  private rijen: Record<string, unknown>[] = [];
  private wijziging: Record<string, unknown> = {};
  private terugSelect = false;
  private conflict: string | null = null;
  private bijwerken = false;

  constructor(
    private readonly db: PGlite,
    private readonly tabel: string,
  ) {}

  select(cols = "*", opties?: { count?: string; head?: boolean }) {
    if (this.soort === "select") {
      const { lijst, embeds } = kolommen(cols);
      this.cols = lijst;
      this.embeds = embeds;
      this.telling = opties?.count === "exact";
      this.alleenTellen = opties?.head === true;
    } else {
      this.terugSelect = true;
      this.cols = kolommen(cols).lijst;
    }
    return this;
  }
  insert(rijen: Record<string, unknown> | Record<string, unknown>[]) {
    this.soort = "insert";
    this.rijen = Array.isArray(rijen) ? rijen : [rijen];
    return this;
  }
  /**
   * Upsert met onConflict. Met ignoreDuplicates gebeurt er bij een botsing
   * niets; zonder worden alleen de meegegeven kolommen bijgewerkt, net als
   * bij PostgREST.
   */
  upsert(
    rijen: Record<string, unknown> | Record<string, unknown>[],
    opties?: { onConflict?: string; ignoreDuplicates?: boolean },
  ) {
    if (!opties?.onConflict) {
      throw new Error("upsert wordt alleen met onConflict ondersteund");
    }
    this.soort = "insert";
    this.rijen = Array.isArray(rijen) ? rijen : [rijen];
    this.conflict = opties.onConflict;
    this.bijwerken = !opties.ignoreDuplicates;
    return this;
  }
  update(wijziging: Record<string, unknown>) {
    this.soort = "update";
    this.wijziging = wijziging;
    return this;
  }
  delete() {
    this.soort = "delete";
    return this;
  }
  eq(kolom: string, waarde: unknown) {
    this.filters.push({ sql: `"${kolom}" = $`, waarden: [waarde] });
    return this;
  }
  not(kolom: string, operator: string, waarde: unknown) {
    if (operator !== "is" || waarde !== null) throw new Error(`not(${operator}) wordt niet ondersteund`);
    this.filters.push({ sql: `"${kolom}" is not null`, waarden: [] });
    return this;
  }
  is(kolom: string, waarde: null) {
    if (waarde !== null) throw new Error("is() wordt alleen met null ondersteund");
    this.filters.push({ sql: `"${kolom}" is null`, waarden: [] });
    return this;
  }
  neq(kolom: string, waarde: unknown) {
    this.filters.push({ sql: `"${kolom}"::text <> $::text`, waarden: [waarde] });
    return this;
  }
  gte(kolom: string, waarde: unknown) {
    this.filters.push({ sql: `"${kolom}" >= $`, waarden: [waarde] });
    return this;
  }
  lte(kolom: string, waarde: unknown) {
    this.filters.push({ sql: `"${kolom}" <= $`, waarden: [waarde] });
    return this;
  }
  /** De PostgREST-vorm "a.eq.x,b.neq.y,c.is.null": een van de voorwaarden. */
  or(uitdrukking: string) {
    const delen: string[] = [];
    const waarden: unknown[] = [];
    for (const deel of uitdrukking.split(",")) {
      const [kolom, operator, ...rest] = deel.split(".");
      const waarde = rest.join(".");
      if (operator === "is" && waarde === "null") delen.push(`"${kolom}" is null`);
      else if (operator === "eq") { delen.push(`"${kolom}"::text = $::text`); waarden.push(waarde); }
      else if (operator === "neq") { delen.push(`"${kolom}"::text is distinct from $::text`); waarden.push(waarde); }
      else throw new Error(`or(${operator}) wordt niet ondersteund`);
    }
    // Eén filter met meerdere plekhouders: elke $ krijgt zijn eigen nummer.
    this.filters.push({ sql: `(${delen.join(" or ")})`, waarden });
    return this;
  }
  ilike(kolom: string, patroon: string) {
    this.filters.push({ sql: `"${kolom}" ilike $`, waarden: [patroon] });
    return this;
  }
  in(kolom: string, waarden: unknown[]) {
    // Als tekst vergelijken, zodat ook een enumkolom met een lijst teksten werkt,
    // zoals PostgREST dat doet.
    const alleTekst = waarden.every((waarde) => typeof waarde === "string");
    this.filters.push({ sql: alleTekst ? `"${kolom}"::text = any($)` : `"${kolom}" = any($)`, waarden: [waarden] });
    return this;
  }
  contains(kolom: string, waarden: unknown[]) {
    this.filters.push({ sql: `"${kolom}" @> $`, waarden: [waarden] });
    return this;
  }
  order(kolom: string, opties?: { ascending?: boolean }) {
    this.volgorde.push(`"${kolom}" ${opties?.ascending === false ? "desc" : "asc"}`);
    return this;
  }
  limit(aantal: number) {
    this.maximum = aantal;
    return this;
  }
  maybeSingle() {
    this.enkel = "maybe";
    return this;
  }
  single() {
    this.enkel = "single";
    return this;
  }

  private where(start: number): { sql: string; waarden: unknown[] } {
    const waarden: unknown[] = [];
    let n = start;
    const delen = this.filters.map((filter) => {
      waarden.push(...filter.waarden);
      return filter.sql.replace(/\$(?!\d)/g, () => `$${(n += 1)}`);
    });
    return { sql: delen.length ? ` where ${delen.join(" and ")}` : "", waarden };
  }

  private async voerUit() {
    const t = `public."${this.tabel}"`;
    if (this.soort === "select") {
      const w = this.where(0);
      let count: number | null = null;
      if (this.telling) {
        const r = await this.db.query<{ n: number }>(`select count(*)::int as n from ${t}${w.sql}`, w.waarden);
        count = Number(r.rows[0].n);
      }
      if (this.alleenTellen) return { data: null, count };
      // De kolommen waarmee ingesloten tabellen worden opgezocht, altijd mee ophalen.
      const bronKolommen = this.embeds.length > 0 ? await kolommenVan(this.db, this.tabel) : undefined;
      const terugen = await Promise.all(this.embeds.map((embed) => terugKolom(this.db, this.tabel, embed, bronKolommen)));
      const fkKolommen = this.embeds.map((embed, index) => (terugen[index] ? "id" : fkKolom(this.tabel, embed, bronKolommen)));
      const cols =
        this.cols === "*" || fkKolommen.length === 0
          ? this.cols
          : [this.cols, ...fkKolommen.map((k) => `"${k}"`)].join(", ");
      let sql = `select ${cols} from ${t}${w.sql}`;
      if (this.volgorde.length) sql += ` order by ${this.volgorde.join(", ")}`;
      if (this.maximum !== null) sql += ` limit ${this.maximum}`;
      const r = await this.db.query<Record<string, unknown>>(sql, w.waarden);
      const rijen: Record<string, unknown>[] = [];
      for (const rij of r.rows) {
        const kopie: Record<string, unknown> = { ...rij };
        for (const embed of this.embeds) {
          // Een-op-veel: de andere tabel wijst naar deze rij, bijvoorbeeld de
          // keuzes van een deelnemer. Dan komt er een lijst terug.
          const terug = terugen[this.embeds.indexOf(embed)];
          if (terug) {
            const lijst = kolommen(embed.kolommen).lijst;
            const doel = await this.db.query<Record<string, unknown>>(
              `select ${lijst} from public."${embed.tabel}" where "${terug}" = $1`,
              [kopie.id],
            );
            kopie[embed.sleutel] = doel.rows;
            continue;
          }
          // Veel-op-een: de kolom in deze rij wijst naar één rij daar.
          const kolom = fkKolom(this.tabel, embed, bronKolommen);
          const waarde = kopie[kolom];
          if (waarde === null || waarde === undefined) {
            kopie[embed.sleutel] = null;
            continue;
          }
          const lijst = kolommen(embed.kolommen).lijst;
          const doel = await this.db.query<Record<string, unknown>>(
            `select ${lijst} from public."${embed.tabel}" where id = $1`,
            [waarde],
          );
          kopie[embed.sleutel] = doel.rows[0] ?? null;
        }
        rijen.push(kopie);
      }
      return { data: this.enkel ? (rijen[0] ?? null) : rijen, count };
    }
    if (this.soort === "insert") {
      const uit: Record<string, unknown>[] = [];
      for (const rij of this.rijen) {
        const sleutels = Object.keys(rij);
        const r = await this.db.query<Record<string, unknown>>(
          `insert into ${t} (${sleutels.map((s) => `"${s}"`).join(", ")}) values (${sleutels
            .map((_s, i) => `$${i + 1}`)
            .join(", ")})${
            this.conflict
              ? ` on conflict (${this.conflict
                  .split(",")
                  .map((k) => `"${k.trim()}"`)
                  .join(", ")}) ${
                  this.bijwerken
                    ? `do update set ${sleutels.map((k) => `"${k}" = excluded."${k}"`).join(", ")}`
                    : "do nothing"
                }`
              : ""
          } returning ${this.terugSelect ? this.cols : "*"}`,
          sleutels.map((s) => rij[s]),
        );
        if (r.rows[0]) uit.push(r.rows[0]);
      }
      return { data: this.enkel ? (uit[0] ?? null) : uit, count: null };
    }
    if (this.soort === "update") {
      const sleutels = Object.keys(this.wijziging).filter((s) => this.wijziging[s] !== undefined);
      const w = this.where(sleutels.length);
      await this.db.query(
        `update ${t} set ${sleutels.map((s, i) => `"${s}" = $${i + 1}`).join(", ")}${w.sql}`,
        [...sleutels.map((s) => this.wijziging[s]), ...w.waarden],
      );
      return { data: null, count: null };
    }
    const w = this.where(0);
    await this.db.query(`delete from ${t}${w.sql}`, w.waarden);
    return { data: null, count: null };
  }

  then<A, B>(
    klaar?:
      | ((waarde: { data: unknown; error: { message: string; code?: string } | null; count: number | null }) =>
          A | PromiseLike<A>)
      | null,
    fout?: ((reden: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.voerUit()
      .then(
        ({ data, count }) => ({ data, count, error: null }),
        (e: unknown) => ({
          data: null,
          count: null,
          error: {
            message: e instanceof Error ? e.message : String(e),
            code: (e as { code?: string }).code,
          },
        }),
      )
      .then(klaar, fout);
  }
}

export function pgliteSupabase(db: PGlite) {
  return {
    from: (tabel: string) => new Vraag(db, tabel),
    /** Een databasefunctie aanroepen met benoemde argumenten. */
    rpc: async (naam: string, args: Record<string, unknown> = {}) => {
      const sleutels = Object.keys(args);
      try {
        const r = await db.query<Record<string, unknown>>(
          `select * from public."${naam}"(${sleutels.map((s, i) => `${s} => $${i + 1}`).join(", ")})`,
          sleutels.map((s) => args[s]),
        );
        return { data: r.rows.length === 1 ? r.rows[0] : r.rows, error: null };
      } catch (e) {
        return {
          data: null,
          error: { message: e instanceof Error ? e.message : String(e), code: (e as { code?: string }).code },
        };
      }
    },
  };
}
