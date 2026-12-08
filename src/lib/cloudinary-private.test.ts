import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadPrivateFile } from "./cloudinary-private";

const env = { cloudName: "demo", apiKey: "k", apiSecret: "s", folderMode: "fixed" as const };
const bytes = Buffer.from("xlsx-bytes");
const PUBLIC_ID = "bartika-jeans/daily-reports/bartika-daily-2026-12-07.xlsx";
const UNSIGNED = "https://res.cloudinary.com/demo/raw/authenticated/bartika-jeans/daily-reports/bartika-daily-2026-12-07.xlsx";

function fake(opts: { unsigned: number | number[]; type?: string }) {
    const calls: { url: string; method: string }[] = [];
    const statuses = Array.isArray(opts.unsigned) ? [...opts.unsigned] : [opts.unsigned];
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: { method?: string }) => {
            const method = init?.method || "GET";
            calls.push({ url, method });
            if (url.endsWith("/raw/upload"))
                return new Response(
                    JSON.stringify({
                        public_id: PUBLIC_ID,
                        // Cloudinary signs the URL it returns for an authenticated asset.
                        secure_url: `https://res.cloudinary.com/demo/raw/authenticated/s--SIGNED--/v1/${PUBLIC_ID}`,
                        type: opts.type ?? "authenticated",
                    }),
                    { status: 200 },
                );
            if (method === "DELETE") return new Response("{}", { status: 200 });
            const next = statuses.length > 1 ? statuses.shift()! : statuses[0];
            return new Response("probe", { status: next });
        }),
    );
    const probes = () => calls.filter((c) => c.url.startsWith("https://res.cloudinary.com"));
    const deletes = () => calls.filter((c) => c.method === "DELETE");
    return { calls, probes, deletes };
}

const upload = () => uploadPrivateFile(env, { name: "bartika-daily-2026-12-07.xlsx", bytes, mime: "application/octet-stream" });

afterEach(() => vi.unstubAllGlobals());

describe("uploadPrivateFile privacy proof", () => {
    it("accepts the upload on a definitive denial and never probes the signed URL", async () => {
        const { probes, deletes } = fake({ unsigned: 401 });
        const out = await upload();
        expect(out.publicId).toBe(PUBLIC_ID);
        expect(probes()).toHaveLength(1);
        expect(probes()[0].url).toBe(UNSIGNED);
        expect(deletes()).toHaveLength(0);
    });

    it.each([403, 404])("treats %i as a definitive denial", async (code) => {
        const { deletes } = fake({ unsigned: code });
        await expect(upload()).resolves.toMatchObject({ publicId: PUBLIC_ID });
        expect(deletes()).toHaveLength(0);
    });

    it("treats a 200 on the unsigned URL as a leak: deletes and says so", async () => {
        const { deletes } = fake({ unsigned: 200 });
        await expect(upload()).rejects.toThrow(/مكشوف/);
        expect(deletes()).toHaveLength(1);
    });

    it.each([429, 500, 503])("treats %i as unproven, retries once, deletes and refuses", async (code) => {
        const { probes, deletes } = fake({ unsigned: code });
        await expect(upload()).rejects.toThrow(new RegExp(`تعذر إثبات.*${code}`));
        expect(probes()).toHaveLength(2); // one retry before calling it unproven
        expect(deletes()).toHaveLength(1);
    });

    it("accepts a retry that comes back denied", async () => {
        const { probes, deletes } = fake({ unsigned: [429, 401] });
        await expect(upload()).resolves.toMatchObject({ publicId: PUBLIC_ID });
        expect(probes()).toHaveLength(2);
        expect(deletes()).toHaveLength(0);
    });

    it("treats a probe that never answers as unproven, not private", async () => {
        const calls: string[] = [];
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string, init?: { method?: string }) => {
                calls.push(url);
                if (url.endsWith("/raw/upload"))
                    return new Response(JSON.stringify({ public_id: PUBLIC_ID, secure_url: "x", type: "authenticated" }), { status: 200 });
                if (init?.method === "DELETE") return new Response("{}", { status: 200 });
                throw new Error("network down");
            }),
        );
        await expect(upload()).rejects.toThrow(/بلا رد/);
    });

    it("deletes and refuses when Cloudinary stored the file as a public upload", async () => {
        const { deletes } = fake({ unsigned: 401, type: "upload" });
        await expect(upload()).rejects.toThrow(/تعذر إثبات/);
        expect(deletes()).toHaveLength(1);
    });
});
