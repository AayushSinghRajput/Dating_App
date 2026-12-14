import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { escapeRegex } from "../utils/escapeRegex.js";
import { containsBannedContent } from "../utils/moderation.js";
import { sanitizeBody } from "../middleware/sanitize.js";

describe("escapeRegex", () => {
  it("escapes regex metacharacters", () => {
    assert.equal(escapeRegex("a.b+c*?(test)[1]{2}^$|\\"), "a\\.b\\+c\\*\\?\\(test\\)\\[1\\]\\{2\\}\\^\\$\\|\\\\");
  });

  it("handles null and undefined safely", () => {
    assert.equal(escapeRegex(null), "");
    assert.equal(escapeRegex(undefined), "");
  });
});

describe("containsBannedContent", () => {
  it("detects prohibited words case-insensitively on word boundaries", () => {
    assert.equal(containsBannedContent("Hello there"), false);
    assert.equal(containsBannedContent("What the FUCK"), true);
    assert.equal(containsBannedContent("analytics"), false);
  });

  it("handles non-string inputs safely", () => {
    assert.equal(containsBannedContent(null), false);
    assert.equal(containsBannedContent(123), false);
    assert.equal(containsBannedContent(""), false);
  });
});

describe("sanitizeBody", () => {
  it("strips $-prefixed and dotted keys from req.body and req.query", () => {
    const req = {
      body: {
        email: "user@example.com",
        $ne: "hack",
        nested: { "a.b": 1, ok: 2 },
        list: [{ $gt: 0, value: "safe" }],
      },
      query: {
        search: "hello",
        $where: "1==1",
        "filter.role": "admin",
      },
    };
    let nextCalled = false;
    sanitizeBody(req, {}, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(req.body, {
      email: "user@example.com",
      nested: { ok: 2 },
      list: [{ value: "safe" }],
    });
    assert.deepEqual(req.query, { search: "hello" });
  });
});
