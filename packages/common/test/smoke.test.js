import { describe, expect, it } from "vitest";
import { jcsCanonicalize, sha256Digest } from "../src/index.js";
describe("common smoke", () => {
    it("JCS + sha256Digest are stable", () => {
        const canonical = jcsCanonicalize({ b: 2, a: 1 });
        expect(canonical).toBe("{\"a\":1,\"b\":2}");
        const dig = sha256Digest(new TextEncoder().encode(canonical));
        expect(dig.startsWith("sha256:")).toBe(true);
    });
});
//# sourceMappingURL=smoke.test.js.map