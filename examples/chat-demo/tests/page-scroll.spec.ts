import { expect, test, type Locator } from "@playwright/test";
import { conversationListLabels } from "../src/labels";
import { overflowConversationCount, overflowExchangeCount } from "../src/OverflowScreen";

interface ScrollRegionState {
  overflows: boolean;
  hiddenLabelBelowFold: boolean;
  scrollsItself: boolean;
  pageScrolls: boolean;
}

// The first three prove the region has a hidden label to keep in; the last is
// issue 422's criterion, the page's scrollHeight equal to its clientHeight.
const containedRegion: ScrollRegionState = {
  overflows: true,
  hiddenLabelBelowFold: true,
  scrollsItself: true,
  pageScrolls: false,
};

// Walks up from the element to its nearest scroll region and scrolls that to its
// top, so a hidden label starting at or past the region's bottom edge is below
// the fold.
async function scrollStateAround(element: Locator): Promise<ScrollRegionState> {
  return element.evaluate((start) => {
    let region: HTMLElement | null = start as HTMLElement;

    while (region !== null && !/(auto|scroll)/.test(getComputedStyle(region).overflowY)) {
      region = region.parentElement;
    }

    if (region === null) {
      throw new Error("no scroll region around the element");
    }

    region.scrollTop = 0;
    const regionBottom = region.getBoundingClientRect().bottom;
    const hiddenLabels = [...region.querySelectorAll(".bowman-sr-only")];
    const overflows = region.scrollHeight > region.clientHeight;
    const hiddenLabelBelowFold = hiddenLabels.some(
      (label) => label.getBoundingClientRect().top >= regionBottom
    );

    region.scrollTop = region.scrollHeight;
    const scrollsItself = region.scrollTop > 0;
    const root = document.documentElement;

    return {
      overflows,
      hiddenLabelBelowFold,
      scrollsItself,
      pageScrolls: root.scrollHeight > root.clientHeight,
    };
  });
}

test.describe("Hidden labels inside an overflowing scroll region", () => {
  test("a conversation list longer than the sidebar scrolls inside the sidebar, and the page does not scroll", async ({
    page,
  }) => {
    await page.goto("/?view=overflow-sidebar");
    const list = page.getByRole("list", { name: conversationListLabels.conversations });

    await expect(list.getByRole("listitem")).toHaveCount(overflowConversationCount);
    expect(await scrollStateAround(list)).toEqual(containedRegion);
  });

  test("a transcript whose links open in a new tab scrolls inside its region, and the page does not scroll", async ({
    page,
  }) => {
    await page.goto("/?view=overflow-transcript");
    const transcript = page.getByRole("log");

    await expect(transcript.getByRole("link")).toHaveCount(overflowExchangeCount);
    expect(await scrollStateAround(transcript)).toEqual(containedRegion);
  });
});
