import { describe, expect, it } from "vitest";

import { leesFout, signedUploadUrl } from "@/lib/results/upload-voortgang";

/**
 * De upload van resultaten met voortgang.
 *
 * Hetzelfde adres als supabase-js gebruikt voor een ondertekende upload, en
 * foutmeldingen in gewone taal in plaats van een technische tekst.
 */
describe("upload van resultaten", () => {
  it("bouwt hetzelfde adres als supabase-js voor een ondertekende upload", () => {
    const url = signedUploadUrl({
      supabaseUrl: "https://abc.supabase.co/",
      bucket: "workshop-results",
      pad: "org/set/1700000000-video.mp4",
      token: "een.token",
    });
    expect(url).toBe(
      "https://abc.supabase.co/storage/v1/object/upload/sign/workshop-results/org/set/1700000000-video.mp4?token=een.token",
    );
  });

  it("zegt in gewone taal dat een bestand te groot is", () => {
    expect(leesFout(413, '{"message":"The object exceeded the maximum allowed size"}')).toContain("downloadlink");
  });

  it("zegt dat een verlopen link opnieuw moet", () => {
    expect(leesFout(400, '{"message":"jwt expired: token"}')).toContain("opnieuw");
  });

  it("geeft bij een onbekende fout de melding van Storage door", () => {
    expect(leesFout(500, '{"message":"Internal error"}')).toBe("Uploaden lukte niet: Internal error");
  });
});
