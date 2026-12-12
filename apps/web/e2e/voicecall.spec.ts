/**
 * Stage 66: talking out loud with a character. The provider is stood in for in the browser (the
 * test seam `window.__frontierVoiceLink`), and the call's start is answered in place of Google, so
 * the call, the live lines, the saved and checked exchange, and the problems are all tried here.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./test.ts";
import { giveDeviceKeys, proj, setUpAi } from "./helpers.ts";

test.describe.configure({ mode: "serial" });

const SHADE = "02 People/Shade.md";

/** A stand-in provider: the test says what happens through `window.__voice`. */
async function fakeProvider(page: Page) {
  await page.addInitScript(() => {
    type Ev = Record<string, unknown> & { type: string };
    const w = window as unknown as {
      __voice: { emit: (e: Ev) => void; typed: string[]; answered: string[]; listening: boolean };
      __frontierVoiceLink: (o: { on: (e: Ev) => void }) => unknown;
    };
    w.__voice = { emit: () => undefined, typed: [], answered: [], listening: true };
    w.__frontierVoiceLink = (o) => ({
      start: async () => {
        w.__voice.emit = o.on;
        setTimeout(() => o.on({ type: "ready" }), 50);
      },
      type: (text: string) => w.__voice.typed.push(text),
      listen: (on: boolean) => (w.__voice.listening = on),
      answer: (_id: string, _name: string, text: string) => w.__voice.answered.push(text),
      levels: () => ({ you: 0.4, them: 0.6 }),
      stop: () => undefined,
    });
  });
}

const emit = (page: Page, e: Record<string, unknown>) =>
  page.evaluate(
    (ev) => (window as unknown as { __voice: { emit: (e: unknown) => void } }).__voice.emit(ev),
    e,
  );

/** Answers the call's start as Google would, through Frontier: a token and the instructions. */
async function answerStart(page: Page) {
  await page.route("**/characters/voice/session", (route) =>
    route.fulfill({
      json: {
        provider: "google",
        model: "google:gemini-4-live",
        providerModel: "gemini-4-live",
        token: "auth_tokens/test",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        voice: { id: "Charon", name: "Charon", note: "low, informative", custom: false },
        instructions: "You are Shade.",
        url: "wss://example.invalid/ws",
        usdPerMinute: 0.023,
        call: "0123456789abcdef",
      },
    }),
  );
}

async function openShade(page: Page) {
  await page.goto(proj(`/talk/${SHADE.replace(" ", "%20")}`));
  await expect(page.locator("h1")).toHaveText("Talk with Shade");
  // A profile, if an earlier test has not made one.
  const draft = page.getByRole("button", { name: "Draft a profile from the entries" });
  if (await draft.isVisible().catch(() => false)) {
    await draft.click();
    await page.getByLabel("Speaks from").fill("The night of the harbor fire");
    await page.getByRole("button", { name: "Approve and start talking" }).click();
  }
  await expect(page.getByRole("button", { name: "Talk out loud with Shade" })).toBeVisible();
}

test("talks out loud with a character: live lines, each exchange saved and checked", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "desktop" && info.project.name !== "phone");
  await setUpAi(
    page,
    { conversation: "sample/reader", extraction: "sample/reader" },
    { key: false },
  );
  await giveDeviceKeys(page, {
    openrouter: "sk-or-browser-test-key",
    google: "AIza-test-key-1234",
  });
  await fakeProvider(page);
  await answerStart(page);
  await openShade(page);

  await page.getByRole("button", { name: "Talk out loud with Shade" }).click();
  const bar = page.getByLabel("Voice call with Shade");
  await expect(bar).toContainText("Listening");
  await expect(bar).toContainText(/0:0\d · about 0¢/);

  // The person speaks: their words fill in as they are heard.
  await emit(page, { type: "speaking", who: "you" });
  await emit(page, { type: "heard", text: "What did you see ", final: false });
  await emit(page, { type: "heard", text: "on the night of the fire?", final: false });
  await expect(bar).toContainText("You're speaking");
  await expect(page.locator(".talk-author.is-hearing")).toHaveText(
    "What did you see on the night of the fire?",
  );
  await page.screenshot({ path: `test-results/voice-you-${info.project.name}.png` });

  // Shade answers aloud; the words stream into a card.
  await emit(page, { type: "speaking", who: "them" });
  await emit(page, { type: "said", text: "Smoke first, from the salt sheds. " });
  await emit(page, { type: "said", text: "Then the bells." });
  await expect(bar).toContainText("Shade is speaking");
  await expect(page.locator(".talk-said").last()).toContainText("Then the bells.");
  await page.screenshot({ path: `test-results/voice-them-${info.project.name}.png` });

  // Looking something up: the character remembers, and the answer goes back to the call.
  await emit(page, { type: "replied" });
  await emit(page, { type: "speaking", who: null });
  await expect(page.locator(".talk-character").last()).toContainText("Then the bells.", {
    timeout: 15_000,
  });
  await expect(page.locator(".talk-call-divider").first()).toContainText("Voice call");
  await emit(page, { type: "look-up", id: "c1", name: "look_up", topic: "Mira" });
  await expect(page.locator(".talk-remembering")).toContainText("looking up “Mira”");
  await expect(bar).toContainText("Shade is remembering");
  await page.screenshot({ path: `test-results/voice-remembering-${info.project.name}.png` });
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __voice: { answered: string[] } }).__voice.answered.length,
      ),
    )
    .toBe(1);
  await emit(page, { type: "said", text: "Mira pulled me out." });
  await emit(page, { type: "replied" });
  await expect(page.locator(".talk-remembering")).toHaveCount(0);

  // Mute and Hold to talk close the microphone; Esc ends the call.
  await page.getByRole("button", { name: "Mute" }).click();
  await expect(bar).toContainText("Muted");
  expect(
    await page.evaluate(
      () => (window as unknown as { __voice: { listening: boolean } }).__voice.listening,
    ),
  ).toBe(false);
  await page.getByRole("button", { name: "Unmute" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Voice call with Shade")).toHaveCount(0);
  await expect(page.locator(".talk-call-divider").last()).toContainText(
    /Voice call ended · 0:\d\d · about 0¢/,
  );

  // What was said is kept: after a reload it is part of the conversation, marked as said aloud.
  await page.reload();
  await expect(page.locator(".talk-author").last()).toHaveText(
    "What did you see on the night of the fire?",
  );
  await expect(page.locator(".talk-stamp .voice-mark").first()).toBeVisible();
});

test("says what is wrong when a call cannot start", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop" && info.project.name !== "phone");
  await setUpAi(page, { conversation: "sample/reader" });
  // Only an OpenRouter key: Frontier asks for a Google key in place, as for any AI feature.
  await openShade(page);
  await page.getByRole("button", { name: "Talk out loud with Shade" }).click();
  const ask = page.getByRole("dialog", {
    name: "Talking with a character runs on your own AI key",
  });
  await expect(ask).toContainText("needs a Google AI Studio key");
  await page.screenshot({ path: `test-results/voice-nokey-${info.project.name}.png` });
  await ask.getByRole("button", { name: "Not now" }).click();
  // Not now: the bar says so, with a way to add a key, and closes back to the box.
  const problem = page.locator(".voice-bar.is-problem");
  await expect(problem).toContainText("Voice needs a live voice key.");
  await expect(problem.getByRole("link", { name: "Add a key" })).toBeVisible();
  await problem.getByRole("button", { name: "Close" }).click();
  await expect(page.getByLabel("Say something to Shade")).toBeVisible();
});

test("shows the voice on the profile and the voice model in Settings", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop");
  await setUpAi(page, { conversation: "sample/reader" }, { key: false });
  await giveDeviceKeys(page, {
    openrouter: "sk-or-browser-test-key",
    openai: "sk-openai-test-1234",
  });
  await openShade(page);
  const profile = page.getByRole("complementary", { name: "Profile" });
  await expect(profile.locator(".talk-voice")).toContainText("OpenAI");
  await profile.getByRole("button", { name: "Change" }).first().click();
  await expect(profile.getByRole("list", { name: "Voices for Shade" })).toContainText("Marin");
  await page.screenshot({ path: `test-results/voice-profile-${info.project.name}.png` });
  await profile.getByRole("button", { name: "Cedar", exact: true }).click();
  await expect(profile.locator(".talk-voice-name strong")).toHaveText("Cedar");

  await page.goto("/settings/you/ai-models");
  const row = page.locator("#task-voice");
  await expect(row).toContainText("Voice conversations");
  await expect(row).toContainText("GPT Realtime 2.1");
  await expect(row).toContainText("Suggested");
  await row.getByRole("button", { name: "Change", exact: true }).click();
  await expect(row.getByRole("option", { name: /Gemini 4 Live/ })).toBeDisabled();
  await row.getByRole("option", { name: /GPT Realtime 2.1 mini/ }).click();
  await expect(row.locator(".model-chip-name")).toHaveText("GPT Realtime 2.1 mini");
  await row.getByRole("button", { name: "Change", exact: true }).click();
  await page.screenshot({
    path: `test-results/voice-settings-${info.project.name}.png`,
    fullPage: true,
  });
  await row.getByRole("button", { name: "Use the suggestion" }).click();
});
