import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadPrivateFile } from "./cloudinary-private";

const env = { cloudName: "demo", apiKey: "k", apiSecret: "s", folderMode: "fixed" as const };
const bytes = Buffer.from("xlsx-bytes");

function fake(opts: { unsigned: number; type?: string }) {
    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { method?: string }) => {
            const method = init?.method || "GET";
            calls.push({ url, method });
            if (url.endsWith("/raw/upload"))
                return new Response(
                    JSON.stringify({
                        public_id: "bartika-jeans/daily-reports/bartika-daily-2026-12-07.xlsx",
                        // Cloudinary signs the URL it returns for an authenticated asset.
                        secure_url:
                            "https://res.cloudinary.com/demo/raw/authenticated/s--SIGNED--/v1/bartika-jeans/daily-reports/bartika-daily-2026-12-07.xlsx",
                        type: opts.type ?? "authenticated",
                    }),
                    { status: 200 },
                );
            if (method === "DELETE") return new Response("{}", { status: 200 });
            return new Response("denied", { status: opts.unsigned });
        }),
    );
    return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("uploadPrivateFile", () => {
    it("accepts the upload when the unsigned URL is refused, and does not delete it", async () => {
        const calls = fake({ unsigned: 401 });
        const out = await uploadPrivateFile(env, { name: "bartika-daily-2026-12-07.xlsx", bytes, mime: "application/octet-stream" });
        expect(out.publicId).toBe("bartika-jeans/daily-reports/bartika-daily-2026-12-07.xlsx");
        // The privacy probe must hit the unsigned URL, never the signed secure_url.
        const probe = calls.find((c) => c.url.startsWith("https://res.cloudinary.com"));
        expect(probe?.url).toBe(
            "https://res.cloudinary.com/demo/raw/authenticated/bartika-jeans/daily-reports/bartika-daily-2026-12-07.xlsx",
        );
        expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    });

    it("deletes and throws when the unsigned URL serves the file", async () => {
        const calls = fake({ unsigned: 200 });
        await expect(
            uploadPrivateFile(env, { name: "bartika-daily-2026-12-07.xlsx", bytes, mime: "application/octet-stream" }),
        ).rejects.toThrow(/تعذر إثبات/);
        expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    });

    it("deletes and throws when Cloudinary stores the file as a public upload", async () => {
        const calls = fake({ unsigned: 401, type: "upload" });
        await expect(
            uploadPrivateFile(env, { name: "bartika-daily-2026-12-07.xlsx", bytes, mime: "application/octet-stream" }),
        ).rejects.toThrow(/تعذر إثبات/);
        expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    });
});
