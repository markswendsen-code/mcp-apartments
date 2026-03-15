#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  checkLoginStatus,
  initiateLogin,
  logout,
  searchApartments,
  getPropertyDetails,
  getFloorPlans,
  scheduleTour,
  contactPropertyManager,
  saveFavorite,
  getFavorites,
  compareProperties,
  setPriceAlert,
  getNeighborhoodInfo,
  filterResults,
  sortResults,
  closeBrowser,
} from "./browser.js";

// ─── Server ───────────────────────────────────────────────────────────────────

const server = new Server(
  {
    name: "apartments",
    version: "1.0.0",
  },
  {
    capabilities: { tools: {} },
  }
);

// ─── Tool Definitions ─────────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    // Auth
    {
      name: "apartments_status",
      description: "Check login status for Apartments.com",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "apartments_login",
      description: "Get login URL and instructions for Apartments.com",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "apartments_logout",
      description: "Log out of Apartments.com and clear saved session",
      inputSchema: { type: "object", properties: {} },
    },
    // Search
    {
      name: "apartments_search",
      description:
        "Search for rental apartments by location with optional filters for price, beds, baths, pet policy, and amenities",
      inputSchema: {
        type: "object",
        required: ["location"],
        properties: {
          location: {
            type: "string",
            description: 'City, neighborhood, or ZIP code (e.g. "Austin TX", "Brooklyn NY", "10001")',
          },
          minPrice: {
            type: "number",
            description: "Minimum monthly rent in USD",
          },
          maxPrice: {
            type: "number",
            description: "Maximum monthly rent in USD",
          },
          minBeds: {
            type: "number",
            description: "Minimum number of bedrooms (0 = studio)",
          },
          maxBeds: {
            type: "number",
            description: "Maximum number of bedrooms",
          },
          minBaths: {
            type: "number",
            description: "Minimum number of bathrooms",
          },
          petFriendly: {
            type: "boolean",
            description: "Filter for pet-friendly properties only",
          },
          amenities: {
            type: "array",
            items: { type: "string" },
            description: 'Desired amenities (e.g. ["gym", "pool", "parking", "in-unit laundry"])',
          },
          propertyType: {
            type: "string",
            description: 'Type of property: "apartment", "house", "condo", "townhouse"',
          },
          maxResults: {
            type: "number",
            description: "Maximum number of results to return (default: 20)",
          },
        },
      },
    },
    // Filter / Sort
    {
      name: "apartments_filter",
      description: "Filter the last search results in memory by price, beds, pet policy, or keyword",
      inputSchema: {
        type: "object",
        properties: {
          maxPrice: { type: "number", description: "Maximum monthly rent" },
          minBeds: { type: "number", description: "Minimum bedrooms" },
          petFriendly: { type: "boolean", description: "Pet-friendly only" },
          keyword: {
            type: "string",
            description: "Keyword to search in name, address, or amenities",
          },
        },
      },
    },
    {
      name: "apartments_sort",
      description: "Sort the last search results in memory",
      inputSchema: {
        type: "object",
        required: ["sortBy"],
        properties: {
          sortBy: {
            type: "string",
            enum: ["price_asc", "price_desc", "rating", "beds"],
            description: "Sort order",
          },
        },
      },
    },
    // Property details
    {
      name: "apartments_details",
      description:
        "Get full property details including description, floor plans, photos, fees, amenities, and policies",
      inputSchema: {
        type: "object",
        required: ["propertyUrl"],
        properties: {
          propertyUrl: {
            type: "string",
            description: "Full URL or path to the property page",
          },
        },
      },
    },
    {
      name: "apartments_floor_plans",
      description: "Get available floor plans and pricing for a property",
      inputSchema: {
        type: "object",
        required: ["propertyUrl"],
        properties: {
          propertyUrl: {
            type: "string",
            description: "Full URL or path to the property page",
          },
        },
      },
    },
    // Tour scheduling
    {
      name: "apartments_schedule_tour",
      description:
        "Schedule a property tour (in-person, virtual, or self-guided). Requires confirm: true to submit.",
      inputSchema: {
        type: "object",
        required: [
          "propertyUrl",
          "preferredDate",
          "preferredTime",
          "tourType",
          "firstName",
          "lastName",
          "email",
          "phone",
        ],
        properties: {
          propertyUrl: { type: "string", description: "Property URL" },
          preferredDate: {
            type: "string",
            description: "Preferred tour date (YYYY-MM-DD)",
          },
          preferredTime: {
            type: "string",
            description: 'Preferred time (e.g. "10:00 AM")',
          },
          tourType: {
            type: "string",
            enum: ["in-person", "virtual", "self-guided"],
            description: "Type of tour",
          },
          firstName: { type: "string", description: "First name" },
          lastName: { type: "string", description: "Last name" },
          email: { type: "string", description: "Email address" },
          phone: { type: "string", description: "Phone number" },
          confirm: {
            type: "boolean",
            description: "Set to true to confirm and submit the tour request",
          },
        },
      },
    },
    // Contact manager
    {
      name: "apartments_contact",
      description:
        "Send a message to a property manager. Requires confirm: true to submit.",
      inputSchema: {
        type: "object",
        required: ["propertyUrl", "name", "email", "message"],
        properties: {
          propertyUrl: { type: "string", description: "Property URL" },
          name: { type: "string", description: "Your full name" },
          email: { type: "string", description: "Your email address" },
          phone: { type: "string", description: "Your phone number (optional)" },
          message: {
            type: "string",
            description: "Message to the property manager",
          },
          moveInDate: {
            type: "string",
            description: "Desired move-in date (optional)",
          },
          confirm: {
            type: "boolean",
            description: "Set to true to confirm and send the message",
          },
        },
      },
    },
    // Favorites
    {
      name: "apartments_save_favorite",
      description:
        "Save a property to your favorites (requires login)",
      inputSchema: {
        type: "object",
        required: ["propertyUrl"],
        properties: {
          propertyUrl: { type: "string", description: "Property URL to save" },
        },
      },
    },
    {
      name: "apartments_get_favorites",
      description: "Get your saved favorite properties (requires login)",
      inputSchema: { type: "object", properties: {} },
    },
    // Compare
    {
      name: "apartments_compare",
      description: "Compare up to 5 properties side by side",
      inputSchema: {
        type: "object",
        required: ["propertyUrls"],
        properties: {
          propertyUrls: {
            type: "array",
            items: { type: "string" },
            description: "Array of property URLs to compare (max 5)",
          },
        },
      },
    },
    // Price alert
    {
      name: "apartments_price_alert",
      description:
        "Set a price drop alert for a property (requires login)",
      inputSchema: {
        type: "object",
        required: ["propertyUrl", "targetPrice", "email"],
        properties: {
          propertyUrl: { type: "string", description: "Property URL" },
          targetPrice: {
            type: "number",
            description: "Alert when rent drops below this amount (USD/month)",
          },
          email: {
            type: "string",
            description: "Email to send the alert to",
          },
        },
      },
    },
    // Neighborhood
    {
      name: "apartments_neighborhood",
      description:
        "Get neighborhood information including walk/transit scores and nearby amenities",
      inputSchema: {
        type: "object",
        required: ["location"],
        properties: {
          location: {
            type: "string",
            description: 'Neighborhood, city, or ZIP code (e.g. "South Austin TX", "10001")',
          },
        },
      },
    },
  ],
}));

// ─── Tool Handlers ────────────────────────────────────────────────────────────

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  const a = (args ?? {}) as Record<string, unknown>;

  try {
    switch (name) {
      // ── Auth ──────────────────────────────────────────────────────────────
      case "apartments_status": {
        const result = await checkLoginStatus();
        return ok(result);
      }

      case "apartments_login": {
        const result = await initiateLogin();
        return ok(result);
      }

      case "apartments_logout": {
        const result = await logout();
        return ok(result);
      }

      // ── Search ────────────────────────────────────────────────────────────
      case "apartments_search": {
        if (!a.location) throw new Error("location is required");
        const results = await searchApartments({
          location: a.location as string,
          minPrice: a.minPrice as number | undefined,
          maxPrice: a.maxPrice as number | undefined,
          minBeds: a.minBeds as number | undefined,
          maxBeds: a.maxBeds as number | undefined,
          minBaths: a.minBaths as number | undefined,
          petFriendly: a.petFriendly as boolean | undefined,
          amenities: a.amenities as string[] | undefined,
          propertyType: a.propertyType as string | undefined,
          maxResults: a.maxResults as number | undefined,
        });
        return ok({
          count: results.length,
          results,
          tip: "Use apartments_filter or apartments_sort to refine these results.",
        });
      }

      case "apartments_filter": {
        const results = filterResults({
          maxPrice: a.maxPrice as number | undefined,
          minBeds: a.minBeds as number | undefined,
          petFriendly: a.petFriendly as boolean | undefined,
          keyword: a.keyword as string | undefined,
        });
        return ok({ count: results.length, results });
      }

      case "apartments_sort": {
        if (!a.sortBy) throw new Error("sortBy is required");
        const results = sortResults(
          a.sortBy as "price_asc" | "price_desc" | "rating" | "beds"
        );
        return ok({ count: results.length, results });
      }

      // ── Property Details ──────────────────────────────────────────────────
      case "apartments_details": {
        if (!a.propertyUrl) throw new Error("propertyUrl is required");
        const details = await getPropertyDetails(a.propertyUrl as string);
        return ok(details);
      }

      case "apartments_floor_plans": {
        if (!a.propertyUrl) throw new Error("propertyUrl is required");
        const result = await getFloorPlans(a.propertyUrl as string);
        return ok(result);
      }

      // ── Tour ──────────────────────────────────────────────────────────────
      case "apartments_schedule_tour": {
        const required = ["propertyUrl", "preferredDate", "preferredTime", "tourType", "firstName", "lastName", "email", "phone"];
        for (const f of required) {
          if (!a[f]) throw new Error(`${f} is required`);
        }
        const result = await scheduleTour({
          propertyUrl: a.propertyUrl as string,
          preferredDate: a.preferredDate as string,
          preferredTime: a.preferredTime as string,
          tourType: a.tourType as "in-person" | "virtual" | "self-guided",
          firstName: a.firstName as string,
          lastName: a.lastName as string,
          email: a.email as string,
          phone: a.phone as string,
          confirm: a.confirm as boolean | undefined,
        });
        return ok(result);
      }

      // ── Contact ───────────────────────────────────────────────────────────
      case "apartments_contact": {
        if (!a.propertyUrl) throw new Error("propertyUrl is required");
        if (!a.name) throw new Error("name is required");
        if (!a.email) throw new Error("email is required");
        if (!a.message) throw new Error("message is required");
        const result = await contactPropertyManager({
          propertyUrl: a.propertyUrl as string,
          name: a.name as string,
          email: a.email as string,
          phone: a.phone as string | undefined,
          message: a.message as string,
          moveInDate: a.moveInDate as string | undefined,
          confirm: a.confirm as boolean | undefined,
        });
        return ok(result);
      }

      // ── Favorites ─────────────────────────────────────────────────────────
      case "apartments_save_favorite": {
        if (!a.propertyUrl) throw new Error("propertyUrl is required");
        const result = await saveFavorite(a.propertyUrl as string);
        return ok(result);
      }

      case "apartments_get_favorites": {
        const result = await getFavorites();
        return ok(result);
      }

      // ── Compare ───────────────────────────────────────────────────────────
      case "apartments_compare": {
        if (!a.propertyUrls || !Array.isArray(a.propertyUrls)) {
          throw new Error("propertyUrls array is required");
        }
        const result = await compareProperties(a.propertyUrls as string[]);
        return ok(result);
      }

      // ── Price Alert ───────────────────────────────────────────────────────
      case "apartments_price_alert": {
        if (!a.propertyUrl) throw new Error("propertyUrl is required");
        if (!a.targetPrice) throw new Error("targetPrice is required");
        if (!a.email) throw new Error("email is required");
        const result = await setPriceAlert({
          propertyUrl: a.propertyUrl as string,
          targetPrice: a.targetPrice as number,
          email: a.email as string,
        });
        return ok(result);
      }

      // ── Neighborhood ──────────────────────────────────────────────────────
      case "apartments_neighborhood": {
        if (!a.location) throw new Error("location is required");
        const result = await getNeighborhoodInfo(a.location as string);
        return ok(result);
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let suggestion = "";
    if (msg.includes("login") || msg.includes("auth")) {
      suggestion = " Hint: Call apartments_login to authenticate first.";
    } else if (msg.includes("timeout") || msg.includes("navigation")) {
      suggestion = " Hint: The page may have taken too long to load. Try again.";
    } else if (msg.includes("selector") || msg.includes("element")) {
      suggestion =
        " Hint: The page structure may have changed. Try apartments_search to find a fresh URL.";
    }
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ success: false, error: msg + suggestion, isError: true }),
        },
      ],
    };
  }
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function ok(data: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

// ─── Start ────────────────────────────────────────────────────────────────────

server.onclose = async () => {
  await closeBrowser();
};

const transport = new StdioServerTransport();
await server.connect(transport);
