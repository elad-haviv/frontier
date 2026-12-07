import { expect, test } from "./test.ts";
import { api, entry, proj } from "./helpers.ts";

/**
 * Maps, chronicles and trees shown in an entry (stage 44): `![[Name]]` draws a card, `[[Name]]` is
 * a link, a prefix names the kind, and a name with nothing behind it says so.
 */
const PATH = "01 Places/Embed Tour.md";
const IMAGE = "99 Appendices/Images/map one.png";

test("an entry shows a map and a chronicle where its text embeds them", async ({ page }) => {
  await page.goto(proj("/maps"));
  const map = await page.evaluate(
    async ({ image }) => {
      const res = await fetch(`${API}/maps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Tour Map", kind: "sphere", image }),
      });
      return ((await res.json()) as { id: string }).id;
    },
    { image: IMAGE },
  );
  const made = await page.request.post(api("/chronicles"), { data: { title: "Tour History" } });
  expect(made.ok(), await made.text()).toBe(true);
  const chronicle = ((await made.json()) as { id: string }).id;
  const draft = await page.request.put(api("/drafts"), {
    data: {
      id: "embedtourabc",
      path: PATH,
      kind: "create",
      text: [
        "# Embed Tour",
        "",
        "A link: [[Tour Map]] and a picture of it:",
        "",
        "![[Tour Map]]",
        "",
        "![[Tour History|480]]",
        "",
        "![[tree:No Such Family]]",
        "",
      ].join("\n"),
      revision: 0,
    },
  });
  expect(draft.ok(), await draft.text()).toBe(true);
  try {
    await page.goto(entry(PATH));
    const maps = page.getByRole("group", { name: "Map: Tour Map" });
    await expect(maps).toBeVisible();
    await expect(maps.getByRole("link", { name: "Open map ↗" })).toHaveAttribute(
      "href",
      new RegExp(`/map/${map}$`),
    );
    const history = page.getByRole("group", { name: "Chronicle: Tour History" });
    await expect(history).toBeVisible();
    expect((await history.boundingBox())!.width).toBeLessThanOrEqual(481);
    await expect(page.getByText("No tree of that name.")).toBeVisible();
    // The plain link opens the map.
    await page.locator(".prose a.link-thing", { hasText: "Tour Map" }).click();
    await expect(page).toHaveURL(new RegExp(`/map/${map}`));
  } finally {
    await page.request.delete(api("/drafts/embedtourabc")).catch(() => undefined);
    await page.request.delete(api(`/maps/${map}`)).catch(() => undefined);
    await page.request.delete(api(`/chronicles/${chronicle}`)).catch(() => undefined);
    const un = (await (await page.request.get(api("/unpublished"))).json()) as {
      drafts: { id: string }[];
    };
    for (const d of un.drafts) await page.request.delete(api(`/drafts/${d.id}`));
  }
});
