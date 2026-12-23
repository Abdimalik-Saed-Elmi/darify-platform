import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/proxy-image/route";

const fetched = vi.fn();
vi.stubGlobal("fetch", fetched);
afterEach(() => void fetched.mockReset());
const ask = (url: string) => GET(new NextRequest(`https://app.example.test/api/proxy-image?url=${encodeURIComponent(url)}`));
const answers = (type: string) => fetched.mockResolvedValue(new Response("bytes", { headers: { "content-type": type } }));

describe("the picture proxy of the PDFs", () => {
  it("passes on a picture from the storage host, which can run nothing", async () => {
    answers("image/png");
    const res = await ask("https://bucket.fra1.digitaloceanspaces.com/logo.png");
    expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([200, "image/png", "bytes"]);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(fetched.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });

  it("asks nothing of a host that only contains the trusted name, or in another way than HTTPS", async () => {
    for (const url of [
      "https://digitaloceanspaces.com.evil.test/x.png",
      "https://evildigitaloceanspaces.com/x.png",
      "https://skynova.dev.evil.test/x.png",
      "https://digitaloceanspaces.com@evil.test/x.png",
      "http://bucket.fra1.digitaloceanspaces.com/x.png",
      "https://bucket.fra1.digitaloceanspaces.com:8443/x.png",
      "http://127.0.0.1:4000/health",
      "not an address",
    ])
      expect((await ask(url)).status, url).toBe(403);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("does not pass on a page from the storage host", async () => {
    answers("text/html; charset=utf-8");
    expect((await ask("https://somebody.fra1.digitaloceanspaces.com/page.html")).status).toBe(415);
  });
});
