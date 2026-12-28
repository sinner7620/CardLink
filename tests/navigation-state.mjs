import assert from "node:assert/strict"

// Exercise real toolbar buttons after a resize with animation disabled.
export async function checkNavigationState(page) {
  const nav = async (key, selector) => {
    await page.locator('[data-tab="' + key + '"]').click()
    await page.waitForSelector(selector, { timeout: 3000 })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await nav("overview", ".overviewPage")
  await nav("settings", ".settingsPaged")
  await nav("review", ".reviewPage")
  await page.setViewportSize({ width: 990, height: 700 })
  await page.locator("[aria-controls=reviewFilterPanel]").click()
  await page.waitForSelector("#reviewFilterPanel")
  const sort = page.locator("[aria-controls=reviewSortPanel]")
  await sort.click()
  await page.waitForSelector("#reviewSortPanel")
  await sort.click()
  // The first response is deliberately late.
  const id = await page.evaluate(async () => {
    const rows = [...document.querySelectorAll("[data-review-id]")]
    const choose = parity => rows.find(row => +row.dataset.reviewId % 2 === parity)
    choose(1).querySelector(".reviewAnswerAction").click()
    await new Promise(resolve => setTimeout(resolve, 5))
    choose(0).querySelector(".reviewAnswerAction").click()
    return choose(0).dataset.reviewId
  })
  const check = () => page.evaluate(() => {
    const row = document.querySelector(".dueAnswer")?.closest("article")
    return [row?.dataset.reviewId, row?.querySelector("iframe")?.contentDocument?.body.innerText,
      document.querySelector(".answerZoomReset")?.textContent]
  })
  await page.waitForTimeout(300)
  assert.deepEqual(await check(), [id, "答" + id, "100%"])
  await page.locator("[aria-label=放大答案]").click()
  const scroll = async (selector, top) => {
    await page.locator(selector).evaluate((node, top) => { node.scrollTop = top }, top)
    await page.waitForTimeout(150)
    assert.equal(await page.locator(selector).evaluate(node => node.scrollTop), top)
  }
  await scroll(".reviewPage", 280)
  await nav("mistakes", ".mistakeWorkspace")
  await scroll(".mistakeSidebar", 1200)
  await nav("review", ".reviewPage")
  await page.waitForTimeout(300)
  assert.deepEqual(await check(), [id, "答" + id, "110%"])
  assert.equal(await page.locator(".reviewPage").evaluate(node => node.scrollTop), 280)
  await nav("mistakes", ".mistakeWorkspace")
  await page.waitForTimeout(200)
  assert.equal(await page.locator(".mistakeSidebar").evaluate(node => node.scrollTop), 1200)
}
