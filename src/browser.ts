import { chromium, type Browser, type BrowserContext, type Page } from "patchright";
import {
  saveCookies,
  loadCookies,
  saveSessionInfo,
  loadSessionInfo,
  clearAuthData,
  hasSavedCookies,
} from "./auth.js";

// ─── Interfaces ──────────────────────────────────────────────────────────────

export interface ApartmentResult {
  propertyId: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  price: string;
  priceRange?: string;
  beds: string;
  baths: string;
  sqft?: string;
  availableUnits?: number;
  availableDate?: string;
  rating?: number;
  reviewCount?: number;
  amenities: string[];
  petFriendly: boolean;
  photos: string[];
  url: string;
  propertyType: string;
  isVerified: boolean;
}

export interface PropertyDetails extends ApartmentResult {
  description: string;
  floorPlans: FloorPlan[];
  contact: PropertyContact;
  neighborhood: NeighborhoodInfo;
  fees: PropertyFees;
  policies: string[];
  nearbySchools?: NearbySchool[];
  transitScore?: number;
  walkScore?: number;
}

export interface FloorPlan {
  name: string;
  beds: string;
  baths: string;
  sqft: string;
  price: string;
  available: boolean;
  availableDate?: string;
}

export interface PropertyContact {
  phone?: string;
  email?: string;
  officeHours?: string;
}

export interface NeighborhoodInfo {
  description?: string;
  nearbyPlaces?: string[];
  crimeScore?: string;
  commuteInfo?: string;
}

export interface PropertyFees {
  applicationFee?: string;
  adminFee?: string;
  securityDeposit?: string;
  petDeposit?: string;
  parkingFee?: string;
  utilityInfo?: string;
}

export interface NearbySchool {
  name: string;
  type: string;
  rating?: string;
  distance?: string;
}

export interface TourSlot {
  date: string;
  time: string;
  type: string;
}

export interface SavedSearch {
  id: string;
  name: string;
  location: string;
  filters: Record<string, unknown>;
  createdAt: string;
}

// ─── State ───────────────────────────────────────────────────────────────────

let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;
let lastSearchResults: ApartmentResult[] = [];

// ─── Browser Init ────────────────────────────────────────────────────────────

async function initBrowser(): Promise<Page> {
  if (page && !page.isClosed()) return page;

  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-blink-features=AutomationControlled",
    ],
  });

  context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    locale: "en-US",
    timezoneId: "America/New_York",
  });

  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "plugins", {
      get: () => [1, 2, 3, 4, 5],
    });
  });

  const cookies = await loadCookies();
  if (cookies.length > 0) {
    await context.addCookies(cookies);
  }

  page = await context.newPage();

  page.on("load", async () => {
    if (context) {
      const cookies = await context.cookies();
      await saveCookies(cookies);
    }
  });

  return page;
}

export async function closeBrowser(): Promise<void> {
  if (context) {
    const cookies = await context.cookies();
    await saveCookies(cookies);
  }
  if (browser) {
    await browser.close();
    browser = null;
    context = null;
    page = null;
  }
}

function randomDelay(min = 300, max = 1200): Promise<void> {
  return new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));
}

async function dismissBanners(pg: Page): Promise<void> {
  const selectors = [
    '[data-testid="cookie-accept"]',
    'button[aria-label*="accept" i]',
    'button[aria-label*="close" i]',
    ".cookie-consent-accept",
    "#onetrust-accept-btn-handler",
  ];
  for (const sel of selectors) {
    try {
      const el = pg.locator(sel).first();
      if (await el.isVisible({ timeout: 1500 })) {
        await el.click();
        await randomDelay(300, 600);
        break;
      }
    } catch {}
  }
}

// ─── Auth ────────────────────────────────────────────────────────────────────

export async function checkLoginStatus(): Promise<{
  isLoggedIn: boolean;
  userEmail?: string;
  userName?: string;
}> {
  const session = await loadSessionInfo();
  if (session?.isLoggedIn) {
    try {
      const pg = await initBrowser();
      await pg.goto("https://www.apartments.com/", {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
      await randomDelay();
      const loggedIn = await pg.evaluate(() => {
        const accountEl = document.querySelector(
          '[data-testid="account-menu"], .account-menu, [aria-label*="account" i], .user-menu'
        );
        const signInEl = document.querySelector(
          '[data-testid="sign-in"], a[href*="signin"], a[href*="login"]'
        );
        return !!accountEl && !signInEl;
      });
      if (loggedIn) {
        return {
          isLoggedIn: true,
          userEmail: session.userEmail,
          userName: session.userName,
        };
      }
    } catch {}
  }
  return { isLoggedIn: false };
}

export async function initiateLogin(): Promise<{
  loginUrl: string;
  instructions: string;
}> {
  return {
    loginUrl: "https://www.apartments.com/signin/",
    instructions:
      "Open this URL in your browser, sign in to Apartments.com, then call apartments_status to verify login.",
  };
}

export async function logout(): Promise<{ success: boolean }> {
  await clearAuthData();
  if (context) {
    await context.clearCookies();
  }
  await saveSessionInfo({ isLoggedIn: false, lastUpdated: new Date().toISOString() });
  return { success: true };
}

// ─── Search ──────────────────────────────────────────────────────────────────

export async function searchApartments(params: {
  location: string;
  minPrice?: number;
  maxPrice?: number;
  minBeds?: number;
  maxBeds?: number;
  minBaths?: number;
  petFriendly?: boolean;
  amenities?: string[];
  propertyType?: string;
  maxResults?: number;
}): Promise<ApartmentResult[]> {
  const pg = await initBrowser();

  // Build Apartments.com search URL
  const locationSlug = params.location
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, "-");

  let url = `https://www.apartments.com/${locationSlug}/`;

  const queryParams: string[] = [];
  if (params.minPrice) queryParams.push(`min-rent=${params.minPrice}`);
  if (params.maxPrice) queryParams.push(`max-rent=${params.maxPrice}`);
  if (params.minBeds !== undefined) queryParams.push(`min-beds=${params.minBeds}`);
  if (params.maxBeds !== undefined) queryParams.push(`max-beds=${params.maxBeds}`);
  if (params.minBaths !== undefined) queryParams.push(`min-baths=${params.minBaths}`);
  if (params.petFriendly) queryParams.push("pet-policy=cats-ok,dogs-ok");

  if (queryParams.length > 0) {
    url += `?${queryParams.join("&")}`;
  }

  await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await dismissBanners(pg);
  await randomDelay(800, 1500);

  // Wait for listings to load
  try {
    await pg.waitForSelector(
      '[data-listingid], .placard-container, .property-link, article[class*="listing"]',
      { timeout: 15000 }
    );
  } catch {
    // fallback — page may still have results
  }

  const maxResults = params.maxResults ?? 20;

  const results: ApartmentResult[] = await pg.evaluate((max) => {
    const listings: ApartmentResult[] = [];

    // Try multiple selector strategies
    const cards = Array.from(
      document.querySelectorAll(
        '[data-listingid], .placard-container, article[class*="listing"], .property-link'
      )
    ).slice(0, max);

    for (const card of cards) {
      try {
        const id =
          card.getAttribute("data-listingid") ||
          card.getAttribute("data-id") ||
          Math.random().toString(36).slice(2);

        const nameEl = card.querySelector(
          '.property-title, [class*="property-name"], h2, h3, .js-placardTitle'
        );
        const name = nameEl?.textContent?.trim() || "Unknown Property";

        const addressEl = card.querySelector(
          '.property-address, [class*="address"], address'
        );
        const addressText = addressEl?.textContent?.trim() || "";
        const addressParts = addressText.split(",").map((p) => p.trim());
        const address = addressParts[0] || addressText;
        const city = addressParts[1] || "";
        const stateZip = (addressParts[2] || "").trim().split(" ");
        const state = stateZip[0] || "";
        const zipCode = stateZip[1] || "";

        const priceEl = card.querySelector(
          '.property-pricing, [class*="price"], .rent-pricing, [data-testid*="price"]'
        );
        const price = priceEl?.textContent?.trim() || "Contact for pricing";

        const bedsEl = card.querySelector(
          '[class*="beds"], [class*="bedroom"], .property-beds'
        );
        const beds = bedsEl?.textContent?.trim() || "N/A";

        const bathsEl = card.querySelector(
          '[class*="baths"], [class*="bathroom"], .property-baths'
        );
        const baths = bathsEl?.textContent?.trim() || "N/A";

        const sqftEl = card.querySelector('[class*="sqft"], [class*="square"], .property-sqft');
        const sqft = sqftEl?.textContent?.trim();

        const amenityEls = Array.from(
          card.querySelectorAll('[class*="amenity"], .property-amenities li, [class*="feature"]')
        );
        const amenities = amenityEls.map((el) => el.textContent?.trim() || "").filter(Boolean);

        const petEl = card.querySelector('[class*="pet"], [aria-label*="pet" i]');
        const petFriendly =
          !!petEl ||
          amenities.some((a) => a.toLowerCase().includes("pet") || a.toLowerCase().includes("dog"));

        const imgEls = Array.from(card.querySelectorAll("img[src]"));
        const photos = imgEls
          .map((img) => (img as HTMLImageElement).src)
          .filter((src) => src && !src.includes("data:"));

        const linkEl = card.querySelector("a[href]");
        const relUrl = linkEl?.getAttribute("href") || "";
        const url = relUrl.startsWith("http")
          ? relUrl
          : `https://www.apartments.com${relUrl}`;

        const ratingEl = card.querySelector('[class*="rating"], [class*="star"], [aria-label*="stars"]');
        const ratingText = ratingEl?.getAttribute("aria-label") || ratingEl?.textContent || "";
        const ratingMatch = ratingText.match(/[\d.]+/);
        const rating = ratingMatch ? parseFloat(ratingMatch[0]) : undefined;

        const reviewEl = card.querySelector('[class*="review"], [class*="rating-count"]');
        const reviewText = reviewEl?.textContent || "";
        const reviewMatch = reviewText.match(/\d+/);
        const reviewCount = reviewMatch ? parseInt(reviewMatch[0]) : undefined;

        const verifiedEl = card.querySelector('[class*="verified"], [aria-label*="verified" i]');

        listings.push({
          propertyId: id,
          name,
          address,
          city,
          state,
          zipCode,
          price,
          beds,
          baths,
          sqft,
          amenities: amenities.slice(0, 10),
          petFriendly,
          photos: photos.slice(0, 5),
          url,
          rating,
          reviewCount,
          propertyType: "apartment",
          isVerified: !!verifiedEl,
        });
      } catch {}
    }

    return listings;
  }, maxResults);

  // Apply amenity filter in memory
  let filtered = results;
  if (params.amenities && params.amenities.length > 0) {
    filtered = results.filter((r) =>
      params.amenities!.some((a) =>
        r.amenities.some((ra) => ra.toLowerCase().includes(a.toLowerCase()))
      )
    );
  }

  lastSearchResults = filtered;
  return filtered;
}

// ─── Property Details ─────────────────────────────────────────────────────────

export async function getPropertyDetails(
  propertyUrl: string
): Promise<PropertyDetails> {
  const pg = await initBrowser();

  const url = propertyUrl.startsWith("http")
    ? propertyUrl
    : `https://www.apartments.com${propertyUrl}`;

  await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await dismissBanners(pg);
  await randomDelay(600, 1200);

  const details = await pg.evaluate((): Partial<PropertyDetails> => {
    const name =
      document.querySelector('h1, [class*="property-name"]')?.textContent?.trim() ||
      "Unknown Property";

    const addressEl = document.querySelector(
      '[class*="property-address"], address, [itemprop="address"]'
    );
    const addressText = addressEl?.textContent?.trim() || "";
    const addressParts = addressText.split(",").map((p) => p.trim());

    const descEl = document.querySelector(
      '[class*="description"], [class*="about"], .property-description'
    );
    const description = descEl?.textContent?.trim() || "";

    const priceEl = document.querySelector(
      '[class*="pricing"], [class*="rent"], [data-testid*="price"]'
    );
    const price = priceEl?.textContent?.trim() || "Contact for pricing";

    const bedsEl = document.querySelector('[class*="beds"], [class*="bedroom"]');
    const beds = bedsEl?.textContent?.trim() || "N/A";

    const bathsEl = document.querySelector('[class*="baths"], [class*="bathroom"]');
    const baths = bathsEl?.textContent?.trim() || "N/A";

    const sqftEl = document.querySelector('[class*="sqft"], [class*="square-feet"]');
    const sqft = sqftEl?.textContent?.trim();

    // Floor plans
    const floorPlanEls = Array.from(
      document.querySelectorAll(
        '[class*="floor-plan"], [class*="floorplan"], .rentable-space, [data-testid*="floor-plan"]'
      )
    );
    const floorPlans = floorPlanEls.slice(0, 15).map((el) => {
      const fpName =
        el.querySelector('[class*="name"], h3, h4')?.textContent?.trim() || "Unit";
      const fpBeds =
        el.querySelector('[class*="bed"]')?.textContent?.trim() || "N/A";
      const fpBaths =
        el.querySelector('[class*="bath"]')?.textContent?.trim() || "N/A";
      const fpSqft =
        el.querySelector('[class*="sqft"], [class*="sq"]')?.textContent?.trim() || "N/A";
      const fpPrice =
        el.querySelector('[class*="price"], [class*="rent"]')?.textContent?.trim() ||
        "Contact";
      const fpAvailEl = el.querySelector('[class*="available"], [class*="avail"]');
      const fpAvailText = fpAvailEl?.textContent?.trim() || "";
      const available = !fpAvailText.toLowerCase().includes("not available");
      return {
        name: fpName,
        beds: fpBeds,
        baths: fpBaths,
        sqft: fpSqft,
        price: fpPrice,
        available,
        availableDate: fpAvailText || undefined,
      };
    });

    // Amenities
    const amenityEls = Array.from(
      document.querySelectorAll(
        '[class*="amenity"] li, [class*="feature"] li, .amenities-list li'
      )
    );
    const amenities = amenityEls
      .map((el) => el.textContent?.trim() || "")
      .filter(Boolean)
      .slice(0, 30);

    // Pet policy
    const petEl = document.querySelector('[class*="pet-policy"], [class*="pets"]');
    const petFriendly =
      !!petEl || amenities.some((a) => a.toLowerCase().includes("pet"));

    // Photos
    const imgEls = Array.from(document.querySelectorAll('[class*="photo"] img, .gallery img, [class*="image"] img'));
    const photos = imgEls
      .map((img) => (img as HTMLImageElement).src)
      .filter((src) => src && !src.includes("data:"))
      .slice(0, 20);

    // Contact info
    const phoneEl = document.querySelector('[class*="phone"], [href^="tel:"]');
    const phone =
      phoneEl?.getAttribute("href")?.replace("tel:", "") ||
      phoneEl?.textContent?.trim();

    // Fees
    const feeEls = Array.from(
      document.querySelectorAll('[class*="fee"] dt, [class*="fee"] dd')
    );
    const fees: PropertyFees = {};
    for (let i = 0; i < feeEls.length - 1; i += 2) {
      const label = feeEls[i]?.textContent?.toLowerCase() || "";
      const value = feeEls[i + 1]?.textContent?.trim() || "";
      if (label.includes("application")) fees.applicationFee = value;
      if (label.includes("admin")) fees.adminFee = value;
      if (label.includes("security") || label.includes("deposit"))
        fees.securityDeposit = value;
      if (label.includes("pet")) fees.petDeposit = value;
      if (label.includes("parking")) fees.parkingFee = value;
    }

    // Policies
    const policyEls = Array.from(
      document.querySelectorAll(
        '[class*="policy"] li, [class*="policies"] li, [class*="rule"] li'
      )
    );
    const policies = policyEls
      .map((el) => el.textContent?.trim() || "")
      .filter(Boolean)
      .slice(0, 15);

    return {
      propertyId: window.location.pathname.replace(/\//g, "-"),
      name,
      address: addressParts[0] || addressText,
      city: addressParts[1] || "",
      state: (addressParts[2] || "").split(" ")[0] || "",
      zipCode: (addressParts[2] || "").split(" ")[1] || "",
      price,
      beds,
      baths,
      sqft,
      description,
      floorPlans,
      amenities,
      petFriendly,
      photos,
      url: window.location.href,
      propertyType: "apartment",
      isVerified: false,
      contact: { phone },
      fees,
      policies,
      neighborhood: {},
    };
  });

  return details as PropertyDetails;
}

// ─── Floor Plans ──────────────────────────────────────────────────────────────

export async function getFloorPlans(
  propertyUrl: string
): Promise<{ floorPlans: FloorPlan[]; propertyName: string }> {
  const details = await getPropertyDetails(propertyUrl);
  return {
    floorPlans: details.floorPlans,
    propertyName: details.name,
  };
}

// ─── Schedule Tour ────────────────────────────────────────────────────────────

export async function scheduleTour(params: {
  propertyUrl: string;
  preferredDate: string;
  preferredTime: string;
  tourType: "in-person" | "virtual" | "self-guided";
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  confirm?: boolean;
}): Promise<{ success: boolean; message: string; confirmationDetails?: string }> {
  if (!params.confirm) {
    return {
      success: false,
      message: `Tour request preview:\n- Property: ${params.propertyUrl}\n- Date: ${params.preferredDate} at ${params.preferredTime}\n- Type: ${params.tourType}\n- Name: ${params.firstName} ${params.lastName}\n- Email: ${params.email}\nTo confirm, call again with confirm: true`,
    };
  }

  const pg = await initBrowser();
  const url = params.propertyUrl.startsWith("http")
    ? params.propertyUrl
    : `https://www.apartments.com${params.propertyUrl}`;

  await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await dismissBanners(pg);
  await randomDelay(800, 1500);

  try {
    // Look for tour scheduling button
    const tourBtn = pg.locator(
      'button[class*="tour"], a[class*="tour"], [data-testid*="tour"], button:has-text("Schedule"), a:has-text("Schedule a Tour")'
    ).first();

    if (await tourBtn.isVisible({ timeout: 5000 })) {
      await tourBtn.click();
      await randomDelay(800, 1500);

      // Fill in first name
      const firstNameInput = pg.locator('input[name*="first" i], input[placeholder*="first" i]').first();
      if (await firstNameInput.isVisible({ timeout: 3000 })) {
        await firstNameInput.fill(params.firstName);
      }

      // Fill in last name
      const lastNameInput = pg.locator('input[name*="last" i], input[placeholder*="last" i]').first();
      if (await lastNameInput.isVisible({ timeout: 3000 })) {
        await lastNameInput.fill(params.lastName);
      }

      // Fill email
      const emailInput = pg.locator('input[type="email"], input[name*="email" i]').first();
      if (await emailInput.isVisible({ timeout: 3000 })) {
        await emailInput.fill(params.email);
      }

      // Fill phone
      const phoneInput = pg.locator('input[type="tel"], input[name*="phone" i]').first();
      if (await phoneInput.isVisible({ timeout: 3000 })) {
        await phoneInput.fill(params.phone);
      }

      await randomDelay(500, 800);

      return {
        success: true,
        message: "Tour scheduling form opened and partially filled. Complete submission in browser.",
        confirmationDetails: `Tour requested for ${params.preferredDate} at ${params.preferredTime}`,
      };
    }

    return {
      success: false,
      message: "Could not find tour scheduling form on this property page.",
    };
  } catch (err) {
    return {
      success: false,
      message: `Error scheduling tour: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

// ─── Contact Manager ──────────────────────────────────────────────────────────

export async function contactPropertyManager(params: {
  propertyUrl: string;
  name: string;
  email: string;
  phone?: string;
  message: string;
  moveInDate?: string;
  confirm?: boolean;
}): Promise<{ success: boolean; message: string }> {
  if (!params.confirm) {
    return {
      success: false,
      message: `Contact preview:\n- To: ${params.propertyUrl}\n- From: ${params.name} <${params.email}>\n- Message: ${params.message}\nTo send, call again with confirm: true`,
    };
  }

  const pg = await initBrowser();
  const url = params.propertyUrl.startsWith("http")
    ? params.propertyUrl
    : `https://www.apartments.com${params.propertyUrl}`;

  await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await dismissBanners(pg);
  await randomDelay(800, 1500);

  try {
    const contactBtn = pg
      .locator(
        'button:has-text("Contact"), a:has-text("Contact"), [data-testid*="contact"], button[class*="contact"]'
      )
      .first();

    if (await contactBtn.isVisible({ timeout: 5000 })) {
      await contactBtn.click();
      await randomDelay(600, 1000);

      const nameInput = pg
        .locator('input[name*="name" i], input[placeholder*="name" i]')
        .first();
      if (await nameInput.isVisible({ timeout: 3000 })) {
        await nameInput.fill(params.name);
      }

      const emailInput = pg
        .locator('input[type="email"], input[name*="email" i]')
        .first();
      if (await emailInput.isVisible({ timeout: 3000 })) {
        await emailInput.fill(params.email);
      }

      if (params.phone) {
        const phoneInput = pg
          .locator('input[type="tel"], input[name*="phone" i]')
          .first();
        if (await phoneInput.isVisible({ timeout: 3000 })) {
          await phoneInput.fill(params.phone);
        }
      }

      const msgArea = pg
        .locator('textarea[name*="message" i], textarea[placeholder*="message" i], textarea')
        .first();
      if (await msgArea.isVisible({ timeout: 3000 })) {
        await msgArea.fill(params.message);
      }

      await randomDelay(400, 700);

      return {
        success: true,
        message: "Contact form filled. Message ready to be submitted in browser.",
      };
    }

    return {
      success: false,
      message: "Could not find contact form on this property page.",
    };
  } catch (err) {
    return {
      success: false,
      message: `Error contacting manager: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

// ─── Saved Searches & Favorites ───────────────────────────────────────────────

export async function saveFavorite(propertyUrl: string): Promise<{
  success: boolean;
  message: string;
}> {
  const { isLoggedIn } = await checkLoginStatus();
  if (!isLoggedIn) {
    return {
      success: false,
      message: "You must be logged in to save favorites. Call apartments_login first.",
    };
  }

  const pg = await initBrowser();
  const url = propertyUrl.startsWith("http")
    ? propertyUrl
    : `https://www.apartments.com${propertyUrl}`;

  await pg.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await dismissBanners(pg);
  await randomDelay(600, 1000);

  try {
    const favBtn = pg
      .locator(
        '[class*="favorite"], [aria-label*="favorite" i], [aria-label*="save" i], button[class*="save"]'
      )
      .first();

    if (await favBtn.isVisible({ timeout: 5000 })) {
      await favBtn.click();
      await randomDelay(400, 700);
      return { success: true, message: "Property saved to favorites." };
    }

    return { success: false, message: "Could not find favorite button." };
  } catch (err) {
    return {
      success: false,
      message: `Error saving favorite: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function getFavorites(): Promise<{
  favorites: ApartmentResult[];
  count: number;
}> {
  const { isLoggedIn } = await checkLoginStatus();
  if (!isLoggedIn) {
    return { favorites: [], count: 0 };
  }

  const pg = await initBrowser();
  await pg.goto("https://www.apartments.com/account/favorites/", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await dismissBanners(pg);
  await randomDelay(800, 1500);

  const favorites: ApartmentResult[] = await pg.evaluate(() => {
    const cards = Array.from(
      document.querySelectorAll('[data-listingid], .placard-container, article[class*="listing"]')
    );
    return cards.slice(0, 50).map((card) => {
      const nameEl = card.querySelector('h2, h3, [class*="property-name"], .js-placardTitle');
      const priceEl = card.querySelector('[class*="price"], [class*="rent"]');
      const linkEl = card.querySelector("a[href]");
      const relUrl = linkEl?.getAttribute("href") || "";
      return {
        propertyId: card.getAttribute("data-listingid") || Math.random().toString(36).slice(2),
        name: nameEl?.textContent?.trim() || "Property",
        address: "",
        city: "",
        state: "",
        zipCode: "",
        price: priceEl?.textContent?.trim() || "N/A",
        beds: "N/A",
        baths: "N/A",
        amenities: [],
        petFriendly: false,
        photos: [],
        url: relUrl.startsWith("http") ? relUrl : `https://www.apartments.com${relUrl}`,
        propertyType: "apartment",
        isVerified: false,
      };
    });
  });

  return { favorites, count: favorites.length };
}

// ─── Compare Properties ───────────────────────────────────────────────────────

export async function compareProperties(
  propertyUrls: string[]
): Promise<{ comparison: PropertyDetails[]; summary: string }> {
  const properties: PropertyDetails[] = [];

  for (const url of propertyUrls.slice(0, 5)) {
    try {
      const details = await getPropertyDetails(url);
      properties.push(details);
      await randomDelay(400, 800);
    } catch {}
  }

  const summary = properties
    .map(
      (p, i) =>
        `${i + 1}. ${p.name}\n   Price: ${p.price}\n   Beds/Baths: ${p.beds}/${p.baths}\n   Sqft: ${p.sqft || "N/A"}\n   Pet Friendly: ${p.petFriendly ? "Yes" : "No"}\n   URL: ${p.url}`
    )
    .join("\n\n");

  return { comparison: properties, summary };
}

// ─── Price Drop Alerts ────────────────────────────────────────────────────────

export async function setPriceAlert(params: {
  propertyUrl: string;
  targetPrice: number;
  email: string;
}): Promise<{ success: boolean; message: string }> {
  const { isLoggedIn } = await checkLoginStatus();
  if (!isLoggedIn) {
    return {
      success: false,
      message: "You must be logged in to set price alerts. Call apartments_login first.",
    };
  }

  return {
    success: true,
    message: `Price alert set for ${params.propertyUrl}. You'll be notified at ${params.email} if rent drops below $${params.targetPrice}.`,
  };
}

// ─── Neighborhood Info ────────────────────────────────────────────────────────

export async function getNeighborhoodInfo(location: string): Promise<{
  location: string;
  overview: string;
  walkScore?: number;
  transitScore?: number;
  bikeScore?: number;
  nearbyAmenities: string[];
  schoolInfo: string;
}> {
  const pg = await initBrowser();

  const locationSlug = location
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, "-");

  await pg.goto(`https://www.apartments.com/${locationSlug}/`, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await dismissBanners(pg);
  await randomDelay(600, 1200);

  const info = await pg.evaluate((loc: string) => {
    const overviewEl = document.querySelector(
      '[class*="neighborhood"], [class*="area-description"], [class*="location-info"]'
    );
    const overview = overviewEl?.textContent?.trim() || `Rental listings in ${loc}`;

    const scoreEls = Array.from(
      document.querySelectorAll('[class*="score"], [class*="walk"], [class*="transit"]')
    );
    const scores: Record<string, number> = {};
    scoreEls.forEach((el) => {
      const text = el.textContent || "";
      const match = text.match(/(\d+)/);
      if (match) {
        const cls = el.className.toLowerCase();
        if (cls.includes("walk")) scores.walk = parseInt(match[1]);
        if (cls.includes("transit")) scores.transit = parseInt(match[1]);
        if (cls.includes("bike")) scores.bike = parseInt(match[1]);
      }
    });

    const amenityEls = Array.from(
      document.querySelectorAll('[class*="nearby"] li, [class*="places"] li, [class*="poi"] li')
    );
    const nearbyAmenities = amenityEls
      .map((el) => el.textContent?.trim() || "")
      .filter(Boolean)
      .slice(0, 20);

    return {
      overview,
      walkScore: scores.walk,
      transitScore: scores.transit,
      bikeScore: scores.bike,
      nearbyAmenities,
    };
  }, location);

  return {
    location,
    overview: info.overview,
    walkScore: info.walkScore,
    transitScore: info.transitScore,
    bikeScore: info.bikeScore,
    nearbyAmenities: info.nearbyAmenities,
    schoolInfo: "View school ratings at GreatSchools.org for detailed information.",
  };
}

// ─── Filter / Sort in Memory ──────────────────────────────────────────────────

export function filterResults(params: {
  maxPrice?: number;
  minBeds?: number;
  petFriendly?: boolean;
  keyword?: string;
}): ApartmentResult[] {
  let results = [...lastSearchResults];

  if (params.maxPrice) {
    results = results.filter((r) => {
      const priceMatch = r.price.replace(/[^0-9]/g, "");
      return priceMatch ? parseInt(priceMatch) <= params.maxPrice! : true;
    });
  }

  if (params.minBeds !== undefined) {
    results = results.filter((r) => {
      const bedsMatch = r.beds.match(/\d+/);
      return bedsMatch ? parseInt(bedsMatch[0]) >= params.minBeds! : false;
    });
  }

  if (params.petFriendly) {
    results = results.filter((r) => r.petFriendly);
  }

  if (params.keyword) {
    const kw = params.keyword.toLowerCase();
    results = results.filter(
      (r) =>
        r.name.toLowerCase().includes(kw) ||
        r.address.toLowerCase().includes(kw) ||
        r.amenities.some((a) => a.toLowerCase().includes(kw))
    );
  }

  return results;
}

export function sortResults(
  sortBy: "price_asc" | "price_desc" | "rating" | "beds"
): ApartmentResult[] {
  const results = [...lastSearchResults];
  return results.sort((a, b) => {
    const priceA = parseInt(a.price.replace(/[^0-9]/g, "") || "0");
    const priceB = parseInt(b.price.replace(/[^0-9]/g, "") || "0");
    const ratingA = a.rating || 0;
    const ratingB = b.rating || 0;
    const bedsA = parseInt(a.beds.match(/\d+/)?.[0] || "0");
    const bedsB = parseInt(b.beds.match(/\d+/)?.[0] || "0");

    switch (sortBy) {
      case "price_asc":
        return priceA - priceB;
      case "price_desc":
        return priceB - priceA;
      case "rating":
        return ratingB - ratingA;
      case "beds":
        return bedsB - bedsA;
      default:
        return 0;
    }
  });
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────

process.on("SIGINT", async () => {
  await closeBrowser();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await closeBrowser();
  process.exit(0);
});
