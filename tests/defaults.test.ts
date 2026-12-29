import { describe, expect, it } from "bun:test";
import { createDefaultPages, padKeys15 } from "../src/config/defaults.js";
import { DEFAULT_VIRTUAL_PROFILE, PROFILES } from "../src/hardware/profiles.js";

describe("default deck configuration", () => {
  it("pads and truncates key arrays to exactly 15 slots", () => {
    const padded = padKeys15([{ kind: "media-playpause" }]);
    expect(padded).toHaveLength(15);
    expect(padded[0]?.kind).toBe("media-playpause");
    expect(padded[14]?.kind).toBe("empty");

    const overflow = padKeys15(
      Array.from({ length: 20 }, (_, i) => ({
        kind: "empty" as const,
        label: `k${i}`,
      })),
    );
    expect(overflow).toHaveLength(15);
    expect(overflow[14]?.label).toBe("k14");
  });

  it("creates 5 default pages with 15 key slots each", () => {
    const pages = createDefaultPages();
    expect(pages.map((p) => p.id)).toEqual([
      "home",
      "spotify",
      "devices",
      "agents",
      "telemetry",
    ]);
    for (const page of pages) {
      expect(page.keys).toHaveLength(15);
    }
  });
});

describe("hardware profiles", () => {
  it("uses Loupedeck Live S (0006) as the default virtual profile", () => {
    expect(DEFAULT_VIRTUAL_PROFILE).toBe(PROFILES["0006"]);
    expect(DEFAULT_VIRTUAL_PROFILE.cols * DEFAULT_VIRTUAL_PROFILE.rows).toBe(
      15,
    );
  });
});
