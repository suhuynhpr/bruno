import { test, expect } from '../../playwright';
import { createCollection, createRequest, selectRequestPaneTab } from '../utils/page/index';
import { buildCommonLocators } from '../utils/page/locators';

// Unique per test: `electronApp` is worker-scoped, so tests sharing a worker share one sidebar. Two
// collections with the same name there make every name-based locator ambiguous.
const collectionNameFor = (suffix: string) => `perf-flows-${suffix}`;
const requestNameFor = (suffix: string) => `Get Users ${suffix}`;

/**
 * Creates a tool item from the collection's own menu. Both types are file-backed items named on
 * creation, so the menu entry opens a name prompt rather than a tab — the tab arrives once the file
 * exists and the watcher reports it.
 */
const createToolItemFromCollectionMenu = async (
  page,
  locators,
  collectionName: string,
  menuLabel: string,
  name: string
) => {
  const collectionRow = locators.sidebar.collection(collectionName);
  const collectionAction = locators.actions.collectionActions(collectionName);

  await expect(async () => {
    await collectionRow.hover();
    await expect(collectionAction).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10000 });
  await collectionAction.click();

  await locators.dropdown.item(menuLabel).click();
  await page.getByTestId('new-tool-item-name-input').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
};

// Serial, unlike the rest of the suite: several of these spawn k6, and load generators running
// concurrently contend for the CPU they are measuring — the runs start late, time out, and the
// numbers they produce describe a starved machine rather than the target. The whole file takes about
// a minute this way.
test.describe.configure({ mode: 'serial' });

test.describe('Perf Test Flows and WebRTC Call Test menu', () => {
  test('collection menu opens Perf Test Flows and WebRTC Call Test with correct tab titles', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-flows-menu');
    const collectionName = collectionNameFor('perf-test-flows-menu');
    const REQUEST_NAME = requestNameFor('perf-test-flows-menu');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, {
      url: 'https://jsonplaceholder.typicode.com/users',
      method: 'GET'
    });

    const tabStrip = page.locator('.tabs-scroll-container');

    await test.step('A new Perf Test Flow opens under its own name, not "Not Found"', async () => {
      await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'checkout-load');

      await expect(tabStrip.locator('.tab-name').filter({ hasText: 'checkout-load' })).toBeVisible();
      await expect(tabStrip.getByText('Not Found')).toHaveCount(0);

      await expect(page.getByTestId('perf-flows-vus-input')).toBeVisible();
      await expect(page.getByTestId('perf-flows-run-button')).toBeVisible();
    });

    await test.step('A new WebRTC Call Test opens under its own name, not "Not Found"', async () => {
      await createToolItemFromCollectionMenu(page, locators, collectionName, 'New WebRTC Call Test', 'call-load');

      await expect(tabStrip.locator('.tab-name').filter({ hasText: 'call-load' })).toBeVisible();
      await expect(tabStrip.getByText('Not Found')).toHaveCount(0);

      await expect(page.getByTestId('webrtc-concurrency-input')).toBeVisible();
    });
  });

  test('adding a flow, a step, and clicking Run in Perf Test Flows actually starts a run', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-flows-run');
    const collectionName = collectionNameFor('perf-test-flows-run');
    const REQUEST_NAME = requestNameFor('perf-test-flows-run');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, {
      url: 'https://jsonplaceholder.typicode.com/users',
      method: 'GET'
    });

    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'run-smoke');

    const k6MissingBanner = page.getByTestId('k6-missing-banner');
    const bannerVisible = await k6MissingBanner.isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    await test.step('Add a flow and set its weight to 100%', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      const flowUidWeightInput = page.locator('[data-testid^="perf-canvas-flow-weight-"]').first();
      await flowUidWeightInput.fill('100');
      await expect(flowUidWeightInput).toHaveValue('100');
    });

    await test.step('Add the request as a step in the flow', async () => {
      const addStepSelect = page.locator('[data-testid^="perf-canvas-add-step-"]').first();
      await addStepSelect.selectOption({ label: REQUEST_NAME });
      await expect(page.locator('[data-testid^="perf-canvas-step-"]').filter({ hasText: REQUEST_NAME })).toBeVisible();
    });

    await test.step('Keep the test short so it finishes quickly regardless of target reachability', async () => {
      await page.getByTestId('perf-flows-duration-input').fill('2');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
    });

    await test.step('Clicking Run actually starts the test, rather than doing nothing', async () => {
      await page.getByTestId('perf-flows-run-button').click();

      await expect(async () => {
        const isRunning = await page.getByText('Running load test...').isVisible().catch(() => false);
        const isStopVisible = await page.getByTestId('perf-flows-stop-button').isVisible().catch(() => false);
        const hasValidationError = await page.getByTestId('perf-flows-error').isVisible().catch(() => false);
        expect(isRunning || isStopVisible || hasValidationError).toBe(true);
      }).toPass({ timeout: 10000 });
    });
  });

  test('a step can be held to its own limit, and the run reports that endpoint against it', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-endpoint-threshold');
    const collectionName = collectionNameFor('perf-test-endpoint-threshold');
    const REQUEST_NAME = requestNameFor('perf-test-endpoint-threshold');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'endpoint-limits');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    await test.step('Build a one-step flow', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      await page.locator('[data-testid^="perf-canvas-flow-weight-"]').first().fill('100');
      await page.locator('[data-testid^="perf-canvas-add-step-"]').first().selectOption({ label: REQUEST_NAME });
      // Adding a step selects its node, so the configuration drawer is already open.
      await expect(page.getByTestId('perf-canvas-drawer')).toBeVisible();
    });

    // 1 ms is unmeetable even against a local server, which is the point: the run-wide limit stays
    // generous, so only this endpoint's own limit can fail the run.
    await test.step('Hold that step to a limit it cannot meet', async () => {
      const openLimits = page.locator('[data-testid^="step-threshold-open-"]').first();
      await openLimits.click();
      await page.locator('[data-testid^="step-threshold-p95-"]').first().fill('1');
      await page.locator('[data-testid^="step-threshold-done-"]').first().click();

      await expect(page.locator('[data-testid^="step-threshold-chip-"]').first()).toHaveText('p95 < 1 ms');
    });

    await test.step('Run it', async () => {
      await page.getByTestId('perf-flows-vus-input').fill('3');
      await page.getByTestId('perf-flows-duration-input').fill('4');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
      await page.getByTestId('perf-flows-run-button').click();
    });

    await test.step('The endpoint is listed against the limit it was measured on', async () => {
      const row = page.getByTestId(`perf-endpoint-row-${REQUEST_NAME}`);
      await expect(row).toBeVisible({ timeout: 60000 });
      await expect(row).toContainText('p95 < 1 ms');
    });

    await test.step('The verdict names the endpoint rather than only reporting a failure', async () => {
      const verdict = page.getByTestId('perf-verdict');
      await expect(verdict).toContainText('Failed');
      await expect(verdict).toContainText(REQUEST_NAME);
    });
  });

  // Two different requests on purpose: the flow's endpoint must appear in the results and the setup
  // request must not, which is what shows the setup phase is excluded from the measurement rather
  // than merely running first.
  test('a setup request runs once, feeds the flows, and stays out of the measurement', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-setup-phase');
    const collectionName = collectionNameFor('perf-test-setup-phase');
    const REQUEST_NAME = requestNameFor('perf-test-setup-phase');
    const locators = buildCommonLocators(page);
    const SETUP_REQUEST_NAME = 'Login Probe';

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createRequest(page, SETUP_REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'setup-phase');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    await test.step('Add a request that runs once before the load', async () => {
      await page.getByTestId('setup-add-step').selectOption({ label: SETUP_REQUEST_NAME });
      await expect(page.getByText(`1. ${SETUP_REQUEST_NAME}`)).toBeVisible();
    });

    await test.step('Capture a value from it for the flows to use', async () => {
      await page.locator('[data-testid^="extract-var-open-"]').first().click();
      await page.locator('[data-testid^="extract-var-name-"]').first().fill('login_status');
      await page.locator('[data-testid^="extract-var-source-"]').first().selectOption('status');
      await page.locator('[data-testid^="extract-var-add-"]').first().click();

      await expect(page.getByText('{{login_status}} = response.status')).toBeVisible();
    });

    await test.step('Build a flow over the other request', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      await page.locator('[data-testid^="perf-canvas-flow-weight-"]').first().fill('100');
      await page.locator('[data-testid^="perf-canvas-add-step-"]').first().selectOption({ label: REQUEST_NAME });
      await expect(page.locator('[data-testid^="perf-canvas-step-"]').filter({ hasText: REQUEST_NAME })).toBeVisible();
    });

    await test.step('Run it', async () => {
      await page.getByTestId('perf-flows-vus-input').fill('3');
      await page.getByTestId('perf-flows-duration-input').fill('4');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
      await page.getByTestId('perf-flows-run-button').click();
    });

    await test.step('The flow endpoint is measured', async () => {
      await expect(page.getByTestId(`perf-endpoint-row-${REQUEST_NAME}`)).toBeVisible({ timeout: 60000 });
    });

    await test.step('The setup request is not reported as an endpoint under test', async () => {
      await expect(page.getByTestId(`perf-endpoint-row-${SETUP_REQUEST_NAME}`)).toHaveCount(0);
    });
  });

  // The point of the test is that every reading passes: the requests are fast local 200s, so nothing
  // but the assertion can fail the run. Before assertions existed this run reported a clean pass.
  test('an assertion on a step fails the run even when every request succeeded', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-assertions');
    const collectionName = collectionNameFor('perf-test-assertions');
    const REQUEST_NAME = requestNameFor('perf-test-assertions');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'assertions');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    await test.step('Build a one-step flow', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      await page.locator('[data-testid^="perf-canvas-flow-weight-"]').first().fill('100');
      await page.locator('[data-testid^="perf-canvas-add-step-"]').first().selectOption({ label: REQUEST_NAME });
      await expect(page.locator('[data-testid^="perf-canvas-step-"]').filter({ hasText: REQUEST_NAME })).toBeVisible();
    });

    await test.step('Assert a body field the response does not carry', async () => {
      await page.locator('[data-testid^="step-assertion-open-"]').first().click();
      await page.locator('[data-testid^="step-assertion-kind-"]').first().selectOption('body');
      await page.locator('[data-testid^="step-assertion-path-"]').first().fill('nope.missing');
      await page.locator('[data-testid^="step-assertion-add-"]').first().click();

      await expect(page.locator('[data-testid^="step-assertion-chip-"]').first()).toHaveText('nope.missing exists');
    });

    await test.step('Run it', async () => {
      await page.getByTestId('perf-flows-vus-input').fill('3');
      await page.getByTestId('perf-flows-duration-input').fill('4');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
      await page.getByTestId('perf-flows-run-button').click();
    });

    await test.step('The assertion is reported with its own pass rate, not folded into the error rate', async () => {
      const row = page.getByTestId('perf-assertion-row-nope.missing exists');
      await expect(row).toBeVisible({ timeout: 60000 });
      await expect(row).toContainText(REQUEST_NAME);
      await expect(row).toContainText('0.00%');
    });

    await test.step('The built-in check is listed as having passed alongside it', async () => {
      await expect(page.getByTestId('perf-assertion-row-a response arrived and was not a 5xx')).toContainText('100.00%');
    });

    await test.step('The verdict names the assertion, since no reading on the panel is over its limit', async () => {
      const verdict = page.getByTestId('perf-verdict');
      await expect(verdict).toContainText('Failed');
      await expect(verdict).toContainText('nope.missing exists');
    });

    // The pass rate says an endpoint answered wrongly and nothing about how: a k6 check contributes a
    // rate and tags, never a payload. This is the whole chain that fills that gap — the script records
    // the response as the check fails, k6 writes it to stderr, the main process parses it off the same
    // stream as its diagnostics, and the count becomes the way in.
    await test.step('The failed count opens the response that actually failed', async () => {
      const failedCount = page.getByTestId(`perf-assertion-failures-${REQUEST_NAME}`);
      await expect(failedCount).toBeVisible({ timeout: 60000 });
      await failedCount.click();

      // `/ping` answers `pong`, which is not JSON — so the body assertion fails on a real 200 whose
      // payload is exactly what a reader needs to see to understand why.
      await expect(page.getByTestId('perf-failure-response-body')).toHaveText('pong');
      await expect(page.getByTestId('perf-failure-checks')).toContainText('nope.missing exists');

      // Closed before the test ends: this file shares one Electron app across its tests, and a modal
      // left open covers the page the next one drives.
      await page.getByTestId('modal-close-button').click();
      await expect(page.getByTestId('perf-failure-modal')).toBeHidden();
    });
  });

  // k6 writes the report while the test executes, so the switch has to be set before the run — the
  // test asserts the whole order, not just that a button appears.
  test('a run asked for an HTML report offers it once the run finishes', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-html-report');
    const collectionName = collectionNameFor('perf-test-html-report');
    const REQUEST_NAME = requestNameFor('perf-test-html-report');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'html-report');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    await test.step('Nothing is offered before a run', async () => {
      await expect(page.getByTestId('perf-html-report-save-button')).toHaveCount(0);
    });

    await test.step('Build a one-step flow and ask for a report', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      await page.locator('[data-testid^="perf-canvas-flow-weight-"]').first().fill('100');
      await page.locator('[data-testid^="perf-canvas-add-step-"]').first().selectOption({ label: REQUEST_NAME });
      await page.getByTestId('perf-html-report-toggle').check();

      await expect(page.getByTestId('perf-html-report-toggle')).toBeChecked();
    });

    await test.step('Run it', async () => {
      await page.getByTestId('perf-flows-vus-input').fill('3');
      await page.getByTestId('perf-flows-duration-input').fill('4');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
      await page.getByTestId('perf-flows-run-button').click();
    });

    await test.step('The report is offered once k6 has written it', async () => {
      await expect(page.getByTestId('perf-html-report-save-button')).toBeVisible({ timeout: 60000 });
    });
  });

  // The history table previously kept only the load shape, so two runs against different environments
  // looked directly comparable. This asserts the run records what it was pointed at.
  test('a finished run records the environment and host it was measured against', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-run-context');
    const collectionName = collectionNameFor('perf-test-run-context');
    const REQUEST_NAME = requestNameFor('perf-test-run-context');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'run-context');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    await test.step('Build a one-step flow', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      await page.locator('[data-testid^="perf-canvas-flow-weight-"]').first().fill('100');
      await page.locator('[data-testid^="perf-canvas-add-step-"]').first().selectOption({ label: REQUEST_NAME });
      await expect(page.locator('[data-testid^="perf-canvas-step-"]').filter({ hasText: REQUEST_NAME })).toBeVisible();
    });

    await test.step('Run it', async () => {
      await page.getByTestId('perf-flows-vus-input').fill('3');
      await page.getByTestId('perf-flows-duration-input').fill('4');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
      await page.getByTestId('perf-flows-run-button').click();
    });

    const history = page.getByTestId('perf-run-history');

    await test.step('The run lands in history naming what it measured', async () => {
      // No environment is selected in this collection, and the column says so rather than sitting blank —
      // a blank cell would read as "the same as the row above".
      await expect(history.getByText('no env')).toBeVisible({ timeout: 60000 });
    });

    await test.step('The host it reached is recorded', async () => {
      await expect(history.getByTitle(/Targets: localhost:8081/)).toBeVisible();
    });
  });

  // Two runs, so there is something to pin and something to measure against it.
  test('a run can be pinned as the baseline every later run is measured against', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-baseline');
    const collectionName = collectionNameFor('perf-test-baseline');
    const REQUEST_NAME = requestNameFor('perf-test-baseline');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'baseline');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

    const history = page.getByTestId('perf-run-history');

    await test.step('Build a one-step flow', async () => {
      await page.getByTestId('perf-flows-add-flow-button').click();
      await page.locator('[data-testid^="perf-canvas-flow-weight-"]').first().fill('100');
      await page.locator('[data-testid^="perf-canvas-add-step-"]').first().selectOption({ label: REQUEST_NAME });
      await page.getByTestId('perf-flows-vus-input').fill('3');
      await page.getByTestId('perf-flows-duration-input').fill('3');
      await page.getByTestId('perf-flows-rampup-input').fill('0');
    });

    await test.step('Run it twice, so history holds two runs', async () => {
      await page.getByTestId('perf-flows-run-button').click();
      await expect(history.locator('tbody tr')).toHaveCount(1, { timeout: 60000 });

      await page.getByTestId('perf-flows-run-button').click();
      await expect(history.locator('tbody tr')).toHaveCount(2, { timeout: 60000 });
    });

    await test.step('Nothing says what runs are compared against until one is pinned', async () => {
      await expect(page.getByTestId('perf-baseline-note')).toHaveCount(0);
    });

    await test.step('Pinning the older run switches every comparison to it', async () => {
      // The oldest run sits at the bottom, which is the one a reader pins as "how it was before".
      await history.locator('tbody tr').last().getByRole('button', { name: 'Pin this run as the baseline' }).click();

      await expect(page.getByTestId('perf-baseline-note')).toBeVisible();
      await expect(history.locator('tr.is-baseline')).toHaveCount(1);
    });

    await test.step('Unpinning returns every row to comparing with the run before it', async () => {
      await history.locator('tr.is-baseline').getByRole('button', { name: 'Unpin this baseline' }).click();

      await expect(page.getByTestId('perf-baseline-note')).toHaveCount(0);
      await expect(history.locator('tr.is-baseline')).toHaveCount(0);
    });

    await test.step('A run opens into a full detail view with its per-endpoint evidence', async () => {
      await history.locator('tbody tr').first().getByRole('button', { name: 'View run detail' }).click();

      const detail = page.getByTestId('perf-run-detail');
      await expect(detail).toBeVisible();
      await expect(detail).toContainText('Where request time went');
      // Runs recorded by this version carry per-endpoint readings — the evidence a report needs.
      await expect(detail).toContainText(REQUEST_NAME);
      // Each run exports on its own, as a report and as raw data.
      await expect(page.getByTestId('perf-run-export-report')).toBeVisible();
      await expect(page.getByTestId('perf-run-export-json')).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(detail).toHaveCount(0);
    });

    await test.step('The analysis report export is offered once runs exist', async () => {
      await expect(page.getByTestId('perf-export-report')).toBeEnabled();
    });
  });

  test('single-request Perf Test tab renders its config form and Run button', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-single-request');
    const collectionName = collectionNameFor('perf-test-single-request');
    const REQUEST_NAME = requestNameFor('perf-test-single-request');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, {
      url: 'https://jsonplaceholder.typicode.com/users',
      method: 'GET'
    });

    await test.step('Open the request and switch to its Perf Test tab', async () => {
      await locators.sidebar.request(REQUEST_NAME).click();
      await selectRequestPaneTab(page, 'Perf Test');

      const k6MissingBanner = page.getByTestId('k6-missing-banner');
      const bannerVisible = await k6MissingBanner.isVisible().catch(() => false);
      test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');

      await expect(page.getByTestId('perf-test-vus-input')).toBeVisible();
      await expect(page.getByTestId('perf-test-run-button')).toBeVisible();
    });

    await test.step('Clicking Run actually starts the test', async () => {
      await page.getByTestId('perf-test-duration-input').fill('2');
      await page.getByTestId('perf-test-rampup-input').fill('0');
      await page.getByTestId('perf-test-run-button').click();

      await expect(async () => {
        const isRunning = await page.getByText('Running load test...').isVisible().catch(() => false);
        const isStopVisible = await page.getByTestId('perf-test-stop-button').isVisible().catch(() => false);
        expect(isRunning || isStopVisible).toBe(true);
      }).toPass({ timeout: 10000 });
    });
  });

  // Runs against the local test server rather than a public API so the run reliably completes and
  // actually produces readings — the results below only exist once requests have come back.
  test('a completed run reports throughput and draws the response-time distribution', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-results');
    const collectionName = collectionNameFor('perf-test-results');
    const REQUEST_NAME = requestNameFor('perf-test-results');
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_NAME, collectionName, {
      url: 'http://localhost:8081/ping',
      method: 'GET'
    });

    await test.step('Open the Perf Test tab', async () => {
      await locators.sidebar.request(REQUEST_NAME).click();
      await selectRequestPaneTab(page, 'Perf Test');

      const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
      test.skip(bannerVisible, 'k6 is not installed in this environment — skipping the run assertion.');
    });

    // Sized for enough traffic to establish a rate at all: the generated script sleeps a second
    // between iterations, and a VU count that only finishes one request spans no time, which is
    // correctly reported as "no rate" rather than a number.
    await test.step('Run a short test against the local server', async () => {
      await page.getByTestId('perf-test-vus-input').fill('5');
      await page.getByTestId('perf-test-duration-input').fill('6');
      await page.getByTestId('perf-test-rampup-input').fill('0');
      await page.getByTestId('perf-test-run-button').click();
    });

    // Anchored on the summary table's own testid rather than the word "Throughput", which also
    // appears in the load-profile help text and so matches before the run has produced anything.
    await test.step('The summary reports a throughput, not just latency and counts', async () => {
      // Generous: the run is 6s, but k6 has to be located and the script compiled first.
      await expect(page.getByTestId('perf-summary-table')).toBeVisible({ timeout: 60000 });
      await expect(page.getByTestId('perf-summary-throughput')).toHaveText(/^\d+(\.\d+)? req\/s$/);
    });

    await test.step('The distribution of response times is drawn', async () => {
      await expect(page.getByTestId('perf-latency-histogram')).toBeVisible();
    });

    // No assertion on the connection-cost note: against a local http server there is nothing to
    // negotiate, so the share stays below the threshold that makes it worth saying.
    await test.step('The time is broken down into the phases it was spent in', async () => {
      await expect(page.getByTestId('perf-latency-phases')).toBeVisible();
      await expect(page.getByTestId('perf-phases-total')).toHaveText(/^\d+(\.\d+)? ms average$/);
      await expect(page.getByTestId('perf-phase-waitingMs')).toContainText('Server');
    });

    await test.step('A healthy local run reports nothing dropped', async () => {
      await expect(page.getByTestId('perf-dropped-iterations')).toHaveCount(0);
    });
  });

  // Pure canvas editing — no k6 run, so this stays fast even in the serial file.
  test('the canvas reorders steps, duplicates flows, and balances traffic weights', async ({ page, createTmpDir }) => {
    const tmpDir = await createTmpDir('perf-test-canvas-editing');
    const collectionName = collectionNameFor('perf-test-canvas-editing');
    const REQUEST_A = `${requestNameFor('canvas-edit')} A`;
    const REQUEST_B = `${requestNameFor('canvas-edit')} B`;
    const locators = buildCommonLocators(page);

    await createCollection(page, collectionName, tmpDir);
    await createRequest(page, REQUEST_A, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createRequest(page, REQUEST_B, collectionName, { url: 'http://localhost:8081/ping', method: 'GET' });
    await createToolItemFromCollectionMenu(page, locators, collectionName, 'New Perf Test Flow', 'canvas-editing');

    const bannerVisible = await page.getByTestId('k6-missing-banner').isVisible().catch(() => false);
    test.skip(bannerVisible, 'k6 is not installed in this environment — the panel does not render without it.');

    const stepNodes = page.locator('.perf-step-node');

    await test.step('An empty canvas offers the first flow', async () => {
      await expect(page.getByTestId('perf-canvas-empty')).toBeVisible();
      await page.locator('.perf-canvas-empty-add').click();
      await expect(page.getByTestId('perf-canvas-empty')).toHaveCount(0);
    });

    await test.step('Build a two-step flow', async () => {
      const addStepSelect = page.locator('[data-testid^="perf-canvas-add-step-"]').first();
      await addStepSelect.selectOption({ label: REQUEST_A });
      await addStepSelect.selectOption({ label: REQUEST_B });
      await expect(stepNodes).toHaveCount(2);
      await expect(stepNodes.first()).toContainText(REQUEST_A);
    });

    await test.step('Moving the second step earlier swaps the order', async () => {
      await stepNodes.nth(1).locator('[data-testid^="perf-canvas-step-move-left-"]').click();
      await expect(stepNodes.first()).toContainText(REQUEST_B);
    });

    await test.step('Duplicating the flow copies its steps under a new name', async () => {
      await page.locator('[data-testid^="perf-canvas-flow-duplicate-"]').first().click();
      await expect(page.locator('[data-testid^="perf-canvas-flow-name-"]')).toHaveCount(2);
      await expect(page.locator('[data-testid^="perf-canvas-flow-name-"]').nth(1)).toHaveValue('Flow 1 copy');
      await expect(stepNodes).toHaveCount(4);
    });

    await test.step('Balance splits the traffic to exactly 100%', async () => {
      await page.getByTestId('perf-flows-balance-button').click();
      await expect(page.locator('[data-testid^="perf-canvas-flow-weight-"]').first()).toHaveValue('50');
      await expect(page.locator('[data-testid^="perf-canvas-flow-weight-"]').nth(1)).toHaveValue('50');
      await expect(page.getByTestId('perf-flows-balance-button')).toHaveCount(0);
    });
  });
});
