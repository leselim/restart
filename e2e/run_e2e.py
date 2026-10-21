"""
End-to-end checks for RESTART, run in a real Chromium against the single-file preview.

    npm run build:preview
    python3 e2e/run_e2e.py [screenshot-dir]

Requires: pip install playwright && playwright install chromium
Each journey starts from a clean browser profile. Fails loudly on console errors or broken expectations.
"""
import asyncio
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


async def journey_first_time(browser):
    ctx, page = await new_page(browser, label="first-time")
    await expect(page.get_by_role("heading", name=re.compile("without losing your place"))).to_be_visible()
    await page.get_by_role("button", name="Set up my workspace").click()
    await page.get_by_label("What should we call you?").fill("Lerato")
    await page.get_by_label("What are you studying?").fill("Python")
    await page.get_by_role("button", name="Continue").click()
    await page.get_by_role("button", name="Pass an exam").click()
    await page.get_by_role("button", name="Continue").click()
    await shot(page, "onboarding-availability")
    await page.get_by_role("button", name="Continue").click()
    await page.get_by_label("Course 1").fill("Intro to Python")
    await page.get_by_label("Topics").fill("Variables\nLoops | Exercise 4\nFunctions")
    await page.get_by_role("button", name="Finish setup").click()
    await expect(page.get_by_role("heading", name="Overview")).to_be_visible()
    await expect(page.get_by_text("Good", exact=False).first).to_be_visible()
    await expect(page.get_by_text("Intro to Python").first).to_be_visible()
    ok("onboarding creates a workspace from what the learner entered")

    # Start a session on the in-progress topic straight from the dashboard.
    await page.get_by_role("button", name=re.compile("Continue studying|Start this topic")).click()
    await expect(page.get_by_role("heading", name="Start a session")).to_be_visible()
    await page.get_by_label("Objective for this session").fill("Finish exercise 4")
    await page.get_by_role("button", name="Start session").click()
    await expect(page.get_by_role("button", name="Pause")).to_be_visible()
    await page.wait_for_timeout(1200)
    t1 = await page.locator(".timer-card__time").inner_text()
    await page.get_by_role("button", name="Pause").click()
    await expect(page.get_by_text("Paused").first).to_be_visible()
    await page.wait_for_timeout(1300)
    t2 = await page.locator(".timer-card__time").inner_text()
    assert t1 <= t2, "timer should not go backwards"
    await page.wait_for_timeout(1200)
    t3 = await page.locator(".timer-card__time").inner_text()
    assert t2 == t3, f"timer kept running while paused ({t2} -> {t3})"
    ok("focus timer pauses using timestamps")
    await page.get_by_role("button", name="Resume").click()
    await page.get_by_role("button", name="End & save checkpoint").click()
    await page.get_by_label("1. What did I cover?").fill("Loops exercises 1–4")
    await page.get_by_label("4. Where exactly should I resume?").fill("Exercise 5")
    await page.get_by_label("5. What is my next action?").fill("Do exercise 5")
    await page.get_by_role("button", name="Save checkpoint").click()
    await expect(page.get_by_role("heading", name="Place saved")).to_be_visible()
    ok("first session ends with a saved checkpoint")
    await page.reload()
    await go(page, "/checkpoints")
    await expect(page.get_by_text("Exercise 5").first).to_be_visible()
    ok("checkpoint persists across a refresh")
    await ctx.close()


async def load_sample(page: Page):
    await page.get_by_role("button", name="Explore with sample data").click()
    await expect(page.get_by_role("heading", name="Overview")).to_be_visible()


async def journey_interrupted(browser):
    ctx, page = await new_page(browser, label="interrupted")
    await load_sample(page)
    await go(page, "/session")
    await page.get_by_role("button", name="Start session").click()
    await expect(page.get_by_role("button", name="Pause")).to_be_visible()
    await page.locator("textarea").first.fill("Snapshots are point-in-time copies")
    await page.get_by_label("New concept").fill("Snapshots")
    await page.get_by_role("button", name="Add", exact=True).click()
    # Park via the inline form
    await page.get_by_label("Thought", exact=True).fill("Call the landlord")
    await page.get_by_role("button", name="Park", exact=True).click()
    await expect(page.get_by_text("Call the landlord")).to_be_visible()
    # Park via the keyboard shortcut
    await page.locator("body").click(position={"x": 5, "y": 5})
    await page.keyboard.press("n")
    await page.get_by_label("What’s on your mind?").fill("Buy bread")
    await page.keyboard.press("Enter")
    await expect(page.get_by_role("button", name="Pause")).to_be_visible()
    await page.wait_for_timeout(600)
    await shot(page, "session-workspace-desktop")
    # Refresh: the session, notes and concepts survive
    await page.reload()
    await page.wait_for_timeout(500)
    await expect(page.get_by_role("button", name="Pause")).to_be_visible()
    await expect(page.locator("textarea").first).to_have_value("Snapshots are point-in-time copies")
    await expect(page.get_by_text("Snapshots", exact=True)).to_be_visible()
    ok("interrupted session survives a refresh with notes and concepts")
    await go(page, "/thoughts")
    await expect(page.get_by_text("Call the landlord")).to_be_visible()
    await expect(page.get_by_text("Buy bread")).to_be_visible()
    ok("thoughts parked mid-session land in the parking lot")
    # Convert a thought into a scheduled task
    await page.get_by_role("listitem").filter(has_text="Buy bread").get_by_role("button", name=re.compile("Make task")).click()
    await page.get_by_label("Also put it on my planner").check()
    await page.get_by_role("button", name=re.compile("Create task|Plan anyway")).click()
    if await page.get_by_role("button", name="Plan anyway").is_visible():
        await page.get_by_role("button", name="Plan anyway").click()
    await page.get_by_role("tab", name=re.compile("Tasks")).click()
    await expect(page.get_by_text("Buy bread")).to_be_visible()
    ok("a thought converts into a planned task")
    await shot(page, "thoughts-desktop")
    await ctx.close()


async def journey_returning_and_catchup(browser):
    ctx, page = await new_page(browser, label="catch-up")
    await load_sample(page)
    await expect(page.get_by_text(re.compile(r"\d+ sessions? slipped"))).to_be_visible()
    await expect(page.get_by_text("Block vs file storage").first).to_be_visible()
    ok("returning learner sees last checkpoint and what slipped")
    await page.get_by_role("button", name="Start catch-up").click()
    await expect(page.get_by_role("heading", name="Catch-up")).to_be_visible()
    rows = page.locator(".backlog-row")
    n = await rows.count()
    assert n >= 3, f"expected missed sessions and due tasks in the backlog, got {n}"
    await shot(page, "catchup-desktop")
    # Squeeze time so not everything fits
    await page.get_by_role("radio", name="Less than usual").check()
    await page.get_by_label("Minutes per day, at most").fill("30")
    await page.wait_for_timeout(200)
    await expect(page.get_by_text(re.compile("won’t fit"))).to_be_visible()
    ok("catch-up refuses to invent study time and explains what does not fit")
    # Drop the last item, split the first
    last = rows.nth(n - 1)
    await last.get_by_role("radio", name="Drop").check()
    await rows.nth(0).get_by_role("radio", name="Split").check()
    await page.get_by_role("radio", name=re.compile("My usual times")).check()
    await page.wait_for_timeout(200)
    await page.get_by_role("button", name="Approve plan").click()
    await expect(page.get_by_role("heading", name="Plan updated")).to_be_visible()
    summary = await page.locator(".card ul").inner_text()
    assert "Moved" in summary and "Removed" in summary, summary
    ok("approved catch-up plan is applied and summarised")
    await page.get_by_role("button", name="Open planner").click()
    await expect(page.get_by_role("heading", name="Planner")).to_be_visible()
    await expect(page.locator(".cal-entry").first).to_be_visible()
    await shot(page, "planner-week-desktop")
    await ctx.close()


async def journey_uncertain(browser):
    ctx, page = await new_page(browser, label="uncertain")
    await load_sample(page)
    await go(page, "/learning")
    await page.get_by_role("link", name="Programming Fundamentals").click()
    await page.get_by_role("link", name="Study Scope and return values").click()
    await page.get_by_role("button", name="Start session").click()
    await page.get_by_label("New concept").fill("Closures")
    await page.get_by_role("button", name="Add", exact=True).click()
    await page.locator(".concept-row").get_by_role("radio", name="Needs work").check()
    await page.get_by_role("button", name="End & save checkpoint").click()
    confusing = page.get_by_label("3. What still confuses me?")
    await expect(confusing).to_have_value("Closures")
    await expect(page.get_by_label("Topic status")).to_have_value("needs_review")
    ok("unclear concepts suggest “Needs review”, never completed")
    await page.get_by_label("4. Where exactly should I resume?").fill("p. 118")
    await shot(page, "checkpoint-form-desktop")
    await page.get_by_role("button", name="Save checkpoint").click()
    await expect(page.get_by_text("A follow-up task was added")).to_be_visible()
    await go(page, "/learning")
    await page.get_by_role("link", name="Programming Fundamentals").click()
    await expect(page.locator(".topic-row").filter(has_text="Scope and return values").get_by_text("Needs review")).to_be_visible()
    ok("topic is flagged for review and a follow-up task exists")
    await go(page, "/thoughts?tab=tasks")
    await expect(page.get_by_text(re.compile("Clear up: Closures"))).to_be_visible()
    await ctx.close()


async def journey_switch_courses(browser):
    ctx, page = await new_page(browser, label="switch")
    await load_sample(page)
    await go(page, "/checkpoints")
    before = await page.locator(".place-card").all_inner_texts()
    # Study a statistics topic; cloud and python places must stay intact
    await go(page, "/learning")
    await page.get_by_role("link", name="Statistics for Data").click()
    await page.get_by_role("link", name="Study Spread and variance").click()
    await page.get_by_role("button", name="Start session").click()
    await page.get_by_role("button", name="End & save checkpoint").click()
    await page.get_by_label("4. Where exactly should I resume?").fill("Practice set Q3")
    await page.get_by_role("button", name="Save checkpoint").click()
    await go(page, "/checkpoints")
    after = await page.locator(".place-card").all_inner_texts()
    assert "Video 3 of 5 at 06:40" in after[0] or any("Video 3 of 5 at 06:40" in a for a in after), after
    assert any("Practice set Q3" in a for a in after), after
    assert any("Chapter 6, p. 112" in a for a in after), after
    assert len(before) == len(after)
    ok("each course keeps its own place when switching")
    await shot(page, "checkpoints-desktop", full=True)
    await ctx.close()


async def journey_planner_conflict(browser):
    ctx, page = await new_page(browser, label="planner")
    await load_sample(page)
    await go(page, "/planner")
    await page.get_by_role("button", name="Plan session").click()
    # Force an overlap with today's sample session at 18:30
    today = await page.evaluate("(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })()")
    dialog = page.locator("dialog[open]")
    await dialog.get_by_label("Date", exact=True).fill(today)
    await dialog.get_by_label("Start", exact=True).fill("18:45")
    await dialog.get_by_label("Name", exact=True).fill("Overlap test")
    await expect(dialog.get_by_text(re.compile("This overlaps"))).to_be_visible()
    await dialog.get_by_role("button", name="Plan session").click()
    await expect(dialog.get_by_role("button", name="Schedule anyway")).to_be_visible()
    ok("schedule conflicts are shown and need explicit confirmation")
    await dialog.get_by_role("button", name="Cancel").click()
    await page.get_by_role("radio", name="Day").check(force=True)
    await shot(page, "planner-day-desktop", full=True)
    await ctx.close()


async def journey_settings_data(browser):
    ctx, page = await new_page(browser, label="settings")
    await load_sample(page)
    await go(page, "/settings")
    await expect(page.get_by_text("Stored only in this browser")).to_be_visible()
    await page.get_by_role("button", name="Remove sample data").click()
    await page.get_by_role("button", name="Remove sample data").last.click()
    await go(page, "/learning")
    await expect(page.get_by_text("Start with one course")).to_be_visible()
    ok("sample data is removable, leaving a clean empty state")
    # Create a course with the form, check validation first
    await page.get_by_role("button", name="New course").first.click()
    await page.get_by_role("button", name="Create course").click()
    await expect(page.get_by_text("Course name is required")).to_be_visible()
    dlg = page.locator("dialog[open]")
    await dlg.get_by_label("Course name").fill("Accounting 101")
    await dlg.get_by_role("textbox", name=re.compile("^Topics")).fill("Double entry\nTrial balance")
    await page.get_by_role("button", name="Create course").click()
    await expect(page.get_by_role("heading", name="Accounting 101")).to_be_visible()
    await expect(page.get_by_text("Trial balance")).to_be_visible()
    ok("course form validates and creates topics")
    # Reorder: move Trial balance up
    await page.get_by_role("button", name="Move Trial balance up").click()
    first = await page.locator(".topic-row__title").first.inner_text()
    assert first == "Trial balance", first
    ok("topics reorder with accessible buttons")
    await ctx.close()


async def screenshots_all(browser):
    for size in ("desktop", "tablet", "mobile"):
        ctx, page = await new_page(browser, size=size, label=f"shots-{size}", scale=2 if size == "mobile" else 1)
        if size == "desktop":
            await shot(page, "welcome-desktop")
        await load_sample(page)
        await page.wait_for_timeout(300)
        full = size != "desktop"
        await shot(page, f"overview-{size}", full=full)
        await no_horizontal_scroll(page, f"overview {size}")
        for route, name in [
            ("/learning", "learning"),
            ("/learning/sample-co-cloud", "course"),
            ("/learning/sample-co-cloud/topics/sample-tp-cloud-block-file", "topic"),
            ("/checkpoints", "checkpoints"),
            ("/planner", "planner"),
            ("/catch-up", "catchup"),
            ("/progress", "progress"),
            ("/thoughts", "thoughts"),
            ("/settings", "settings"),
            ("/session", "session-setup"),
        ]:
            await go(page, route)
            await page.wait_for_timeout(200)
            await shot(page, f"{name}-{size}", full=full)
            await no_horizontal_scroll(page, f"{route} {size}")
        ok(f"all screens render without horizontal scroll at {size}")
        await ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for j in (journey_first_time, journey_interrupted, journey_returning_and_catchup, journey_uncertain, journey_switch_courses, journey_planner_conflict, journey_settings_data, screenshots_all):
            print(j.__name__)
            await j(browser)
        await browser.close()
    print(f"\n{len(passed)} checks passed")
    if errors:
        print("\nConsole errors:")
        print("\n".join(errors))
        sys.exit(1)


asyncio.run(main())
