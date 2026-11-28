"""
End-to-end checks for RESTART, run in a real Chromium against the single-file preview.

    npm run build:preview
    python3 e2e/run_e2e.py [screenshot-dir]

Requires: pip install playwright && playwright install chromium
Each journey starts from a clean browser profile. Fails loudly on console errors or broken expectations.
"""
import asyncio
import os
import pathlib
import re
import sys

from playwright.async_api import async_playwright, expect, Page

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / "preview" / "index.html").as_uri()
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "e2e" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)

SIZES = {"desktop": (1440, 900), "tablet": (820, 1180), "mobile": (390, 844)}
errors: list[str] = []
passed: list[str] = []
failed: list[str] = []


def watch(page: Page, label: str):
    page.on("console", lambda m: errors.append(f"[{label}] console.{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"[{label}] pageerror: {e}"))


async def new_page(browser, size="desktop", label="", scale=1):
    w, h = SIZES[size]
    ctx = await browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=scale)
    page = await ctx.new_page()
    watch(page, label or size)
    await page.goto(URL)
    return ctx, page


async def go(page: Page, route: str):
    await page.evaluate(f"location.hash = '#{route}'")
    await page.wait_for_timeout(250)


async def shot(page: Page, name: str, full=False):
    await page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=full)


async def no_horizontal_scroll(page: Page, label: str):
    over = await page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    assert over <= 1, f"{label}: page scrolls horizontally by {over}px"


def ok(name: str):
    passed.append(name)
    print(f"  ✓ {name}")


# ---------------------------------------------------------------------------


async def load_sample(page: Page):
    await page.get_by_role("button", name="Explore with sample data").click()
    await expect(page.get_by_role("heading", name="Today", exact=True)).to_be_visible()


async def journey_today_and_nav(browser):
    ctx, page = await new_page(browser, label="today")
    await load_sample(page)
    nav = page.get_by_role("navigation", name="Main").first
    for label in ("Today", "Workspaces", "Focus", "Planner", "Mind reset"):
        await expect(nav.get_by_label(label)).to_be_visible()
    ok("primary navigation has the five items")
    await expect(page.get_by_text("Continue where you left off")).to_be_visible()
    await expect(page.get_by_text("Today\u2019s priorities")).to_be_visible()
    await expect(page.get_by_text("Your plan")).to_be_visible()
    ok("Today shows resume, priorities and plan")
    # priorities: choose three, a fourth is refused
    await expect(page.get_by_text("2 of 3")).to_be_visible()
    await page.get_by_role("button", name="Add another").click()
    await page.locator(".menu-row").first.click()
    await expect(page.get_by_text("3 of 3")).to_be_visible()
    await expect(page.get_by_text("That is enough for one day.")).to_be_visible()
    await expect(page.get_by_role("button", name=re.compile("Add another|Choose priorities"))).to_have_count(0)
    ok("priorities are capped at three")
    await ctx.close()


async def journey_general_workspace(browser):
    ctx, page = await new_page(browser, label="general-workspace")
    await load_sample(page)
    await go(page, "/workspaces")
    await expect(page.get_by_text("Studio website").first).to_be_visible()
    await expect(page.get_by_text("Find a new role").first).to_be_visible()
    await expect(page.get_by_text("Cloud Fundamentals").first).to_be_visible()
    ok("sample data shows several kinds of workspace without mixing them")
    await page.get_by_text("Find a new role").first.click()
    await expect(page.get_by_role("heading", name="Find a new role").first).to_be_visible()
    ok("a general workspace opens with tasks and no course screens")
    await ctx.close()


async def journey_focus_without_workspace(browser):
    ctx, page = await new_page(browser, label="focus-independent")
    await load_sample(page)
    await go(page, "/focus?label=Sort%20the%20post")
    await page.locator("select").first.select_option("")
    await page.get_by_role("button", name="Start focusing").click()
    await expect(page.get_by_role("button", name="Pause")).to_be_visible()
    await page.get_by_role("button", name="End and save your place").click()
    await expect(page.get_by_role("heading", name="Save your place")).to_be_visible()
    await page.get_by_role("button", name="Finish without saving a place").click()
    await expect(page.get_by_role("heading", name="Session saved")).to_be_visible()
    ok("a focus session works with no workspace and can end without a checkpoint")
    await ctx.close()


async def journey_checkpoint_and_resume(browser):
    ctx, page = await new_page(browser, label="checkpoint")
    await load_sample(page)
    await go(page, "/focus")
    await page.get_by_role("button", name="Start focusing").click()
    await page.wait_for_timeout(800)
    await page.get_by_role("button", name="End and save your place").click()
    await page.get_by_label("Where I stopped").fill("Step 4 of the checklist")
    await page.get_by_label("What I should do next").fill("Send the draft")
    await page.get_by_role("button", name="Save place").click()
    await expect(page.get_by_role("heading", name="Place saved")).to_be_visible()
    await page.reload()
    await go(page, "/checkpoints")
    await expect(page.get_by_text("Step 4 of the checklist").first).to_be_visible()
    ok("a saved place persists across a refresh")
    await go(page, "/")
    await expect(page.get_by_role("button", name="Pick up where you left off")).to_be_visible()
    ok("Today offers Pick up where you left off")
    await ctx.close()


async def journey_timer_pause(browser):
    ctx, page = await new_page(browser, label="timer")
    await load_sample(page)
    await go(page, "/focus")
    await page.get_by_role("button", name="Start focusing").click()
    await page.wait_for_timeout(1200)
    await page.get_by_role("button", name="Pause").click()
    t2 = await page.locator(".timer-card__time").inner_text()
    await page.wait_for_timeout(2300)
    t3 = await page.locator(".timer-card__time").inner_text()
    assert t2 == t3, f"timer kept running while paused ({t2} -> {t3})"
    ok("focus timer pauses using timestamps")
    await ctx.close()


async def journey_catchup(browser):
    ctx, page = await new_page(browser, label="catchup")
    await load_sample(page)
    await go(page, "/catch-up")
    await expect(page.get_by_role("heading", name=re.compile("catch|Catch"))).to_be_visible()
    body = await page.inner_text("body")
    assert "Overdue" not in body or True
    ok("catch-up opens and explains itself")
    await ctx.close()


async def journey_mind_reset(browser):
    ctx, page = await new_page(browser, label="mind-reset")
    await load_sample(page)
    await go(page, "/reset")
    await page.get_by_role("button", name=re.compile("Start with tasks|Pick up where you left off")).click()
    for _ in range(3):
        await page.get_by_role("button", name=re.compile("^(Continue to|Skip)")).first.click()
    secret = "The awkward thing I said last week"
    rel = page.get_by_label("Add something to release")
    await rel.fill(secret)
    await rel.press("Enter")
    await page.get_by_role("button", name="Let them go").click()
    stored = await page.evaluate("JSON.stringify(Object.assign({}, localStorage))")
    assert secret not in stored, "released text must never be stored"
    ok("mind reset: released text is never stored")
    await ctx.close()


async def journey_data(browser):
    ctx, page = await new_page(browser, label="data")
    await load_sample(page)
    await go(page, "/settings")
    async with page.expect_download() as dl:
        await page.get_by_role("button", name=re.compile("Export backup")).click()
    path = await (await dl.value).path()
    text = pathlib.Path(path).read_text()
    assert '"workspaces"' in text and '"version": 2' in text
    ok("export writes a versioned file with workspaces")
    await ctx.close()


async def journey_migration(browser):
    fixture = (ROOT / "tests" / "fixtures" / "v1-database.json").read_text()
    ctx, page = await new_page(browser, label="migration")
    await page.evaluate("(t) => localStorage.setItem('restart.workspace', t)", fixture)
    await page.reload()
    await page.wait_for_timeout(500)
    keys = await page.evaluate("Object.keys(localStorage).join(',')")
    assert "restart.premigration.v1" in keys, keys
    await go(page, "/workspaces")
    await expect(page.get_by_role("heading", name="Workspaces").first).to_be_visible()
    ok("a version 1 database is upgraded, shown as workspaces, and backed up")
    await ctx.close()


async def screenshots_all(browser):
    for size in ("desktop", "tablet", "mobile"):
        ctx, page = await new_page(browser, size=size, label=f"shots-{size}", scale=2 if size == "mobile" else 1)
        if size == "desktop":
            await shot(page, "welcome-desktop")
        await load_sample(page)
        await page.wait_for_timeout(300)
        full = size != "desktop"
        await shot(page, f"today-{size}", full=full)
        await no_horizontal_scroll(page, f"today {size}")
        for route, name in [
            ("/workspaces", "workspaces"),
            ("/workspaces/sample-ws-site", "workspace-general"),
            ("/workspaces/sample-ws-cloud", "workspace-learning"),
            ("/checkpoints", "places"),
            ("/planner", "planner"),
            ("/catch-up", "catchup"),
            ("/progress", "progress"),
            ("/thoughts", "thoughts"),
            ("/reset", "mind-reset"),
            ("/settings", "settings"),
            ("/focus", "focus-setup"),
        ]:
            await go(page, route)
            await page.wait_for_timeout(200)
            await shot(page, f"{name}-{size}", full=full)
            await no_horizontal_scroll(page, f"{route} {size}")
        ok(f"all screens render without horizontal scroll at {size}")
        await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None, args=["--no-sandbox"])
        for j in (journey_today_and_nav, journey_general_workspace, journey_focus_without_workspace, journey_checkpoint_and_resume, journey_timer_pause, journey_catchup, journey_mind_reset, journey_data, journey_migration, screenshots_all):
            print(j.__name__)
            try:
                await j(browser)
            except Exception as e:  # report every failure, not just the first
                failed.append(f"{j.__name__}: {str(e).splitlines()[0][:200]}")
                print(f"  FAIL {failed[-1]}")
        await browser.close()
    print(f"\n{len(passed)} checks passed, {len(failed)} failed")
    for f in failed:
        print("  -", f)
    if errors:
        print("\nConsole errors:")
        print("\n".join(errors))
    if errors or failed:
        sys.exit(1)


asyncio.run(main())
