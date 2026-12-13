import { expect, test } from "@playwright/test";
import { mockBackendUrl } from "./ports";

test.beforeEach(async ({ request }) => {
  await request.post(`${mockBackendUrl}/__test__/reset`);
});

test("loads history and sends a confirmed message", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#connection")).toHaveText("Connected");
  await expect(page.locator(".chat-message")).toHaveCount(1);
  await expect(page.locator(".message-content")).toHaveText(
    "hello from history",
  );

  await page.fill("#username", "alice");
  await page.fill("#user-textbox", "hello e2e");
  await page.click("#send-button");

  await expect(page.locator(".chat-message")).toHaveCount(2);
  await expect(page.locator(".chat-message").last()).toContainText("hello e2e");
  await expect(page.locator("#user-textbox")).toHaveValue("");
  await expect(page.locator("#send-button")).toHaveText("Send");

  await page.reload();

  await expect(page.locator("#connection")).toHaveText("Connected");
  await expect(page.locator(".chat-message")).toHaveCount(2);
  await expect(page.locator(".chat-message").last()).toContainText("hello e2e");
});

test("stops reconnecting and reconnects with the Retry button", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.locator("#connection")).toHaveText("Connected");

  await request.post(`${mockBackendUrl}/__test__/down`);

  await expect(page.locator("#connection")).toHaveText("Disconnected", {
    timeout: 15_000,
  });
  await expect(page.locator("#retry-button")).toBeVisible();

  await request.post(`${mockBackendUrl}/__test__/up`);
  await page.click("#retry-button");

  await expect(page.locator("#connection")).toHaveText("Connected");
  await expect(page.locator("#retry-button")).toBeHidden();
  await expect(page.locator(".chat-message")).toHaveCount(1);
});

test("retries automatically when the browser comes back online", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.locator("#connection")).toHaveText("Connected");

  await request.post(`${mockBackendUrl}/__test__/down`);
  await expect(page.locator("#connection")).toHaveText("Disconnected", {
    timeout: 15_000,
  });

  await request.post(`${mockBackendUrl}/__test__/up`);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });

  await expect(page.locator("#connection")).toHaveText("Connected");
  await expect(page.locator("#retry-button")).toBeHidden();
});
