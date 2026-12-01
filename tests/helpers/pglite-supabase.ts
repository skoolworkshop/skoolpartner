import type { PGlite } from "@electric-sql/pglite";

/**
 * Een klein stukje Supabase-client bovenop PGlite.
 *
 * Genoeg om bibliotheekcode die createServiceSupabase gebruikt tegen de echte
 * migraties te laten draaien: select (met count en head), eq, not is null,
 * in, order, limit, maybeSingle, single, insert, update en delete.
 *
 * Ingesloten tabellen zoals "organizations ( name )" worden niet opgehaald;
 * dat veld komt als null terug. Gebruik het dus alleen voor code waarvan het
 * getoetste gedrag daar niet van afhangt.
 */

type Filter = { sql: string; waarden: unknown[] };

function kolommen(select: string): { lijst: string; embeds: string[] } {
  const embeds: string[] = [];
  const zonder = select.replace(/(\w+)\s*\(([^)]*)\)/g, (_heel, naam: string) => {
    embeds.push(naam);
    return "";
  });
  const delen = zonder
    .split(",")
    .map((deel) => deel.trim())
    .filter(Boolean);
  return { lijst: delen.length === 0 ? "*" : delen.map((d) => (d === "*" ? "*" : `"${d}"`)).join(", "), embeds };
}

class Vraag implements PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }> {
  private soort: "select" | "insert" | "update" | "delete" = "select";
  private cols = "*";
  private embeds: string[] = [];
  private telling = false;
  private alleenTellen = false;
  private filters: Filter[] = [];
  private volgorde: string[] = [];
  private maximum: number | null = null;
  private enkel: "maybe" | "single" | null = null;
  private rijen: Record<string, unknown>[] = [];
  private wijziging: Record<string, unknown> = {};
  private terugSelect = false;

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
  in(kolom: string, waarden: unknown[]) {
    this.filters.push({ sql: `"${kolom}" = any($)`, waarden: [waarden] });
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
      return filter.sql.replace("$", () => `$${(n += 1)}`);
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
      let sql = `select ${this.cols} from ${t}${w.sql}`;
      if (this.volgorde.length) sql += ` order by ${this.volgorde.join(", ")}`;
      if (this.maximum !== null) sql += ` limit ${this.maximum}`;
      const r = await this.db.query<Record<string, unknown>>(sql, w.waarden);
      const rijen = r.rows.map((rij) => {
        const kopie = { ...rij };
        for (const embed of this.embeds) kopie[embed] = null;
        return kopie;
      });
      return { data: this.enkel ? (rijen[0] ?? null) : rijen, count };
    }
    if (this.soort === "insert") {
      const uit: Record<string, unknown>[] = [];
      for (const rij of this.rijen) {
        const sleutels = Object.keys(rij);
        const r = await this.db.query<Record<string, unknown>>(
          `insert into ${t} (${sleutels.map((s) => `"${s}"`).join(", ")}) values (${sleutels
            .map((_s, i) => `$${i + 1}`)
            .join(", ")}) returning ${this.terugSelect ? this.cols : "*"}`,
          sleutels.map((s) => rij[s]),
        );
        uit.push(r.rows[0]);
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
    klaar?: ((waarde: { data: unknown; error: { message: string } | null; count: number | null }) => A | PromiseLike<A>) | null,
    fout?: ((reden: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.voerUit()
      .then(
        ({ data, count }) => ({ data, count, error: null }),
        (e: unknown) => ({ data: null, count: null, error: { message: e instanceof Error ? e.message : String(e) } }),
      )
      .then(klaar, fout);
  }
}

export function pgliteSupabase(db: PGlite) {
  return {
    from: (tabel: string) => new Vraag(db, tabel),
  };
}
