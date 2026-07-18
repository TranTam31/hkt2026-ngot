import assert from "node:assert/strict";
import test from "node:test";
import { buildQuery } from "../../src/lib/connectors/gmail";

// Chỉ email thành viên → OR các from/to, bọc trong {..}.
test("gộp email thành viên bằng OR", () => {
  const q = buildQuery({
    cursor: null,
    memberEmails: ["hanh@aiv.org", "son@aiv.org"],
    backfillDays: 30,
  });
  assert.match(q, /\{.*from:hanh@aiv\.org to:hanh@aiv\.org.*\}/);
  assert.match(q, /from:son@aiv\.org to:son@aiv\.org/);
  assert.match(q, /after:\d+/);
});

// Email thành viên HOẶC label → cả hai nằm trong {..}.
test("kết hợp email thành viên OR label", () => {
  const q = buildQuery({
    cursor: null,
    memberEmails: ["hanh@aiv.org"],
    filterLabel: "AIV",
    backfillDays: 30,
  });
  assert.match(q, /\{from:hanh@aiv\.org to:hanh@aiv\.org label:AIV\}/);
});

// Chỉ label khi không có email thành viên.
test("chỉ label khi không có email", () => {
  const q = buildQuery({ cursor: null, filterLabel: "AIV", backfillDays: 30 });
  assert.match(q, /\{label:AIV\}/);
});

// Không tiêu chí nào → chỉ after (backfill toàn bộ trong khoảng).
test("không tiêu chí → chỉ after", () => {
  const q = buildQuery({ cursor: null, backfillDays: 30 });
  assert.doesNotMatch(q, /\{/);
  assert.match(q, /^after:\d+$/);
});

// Cursor có → after dùng cursor thay vì backfill.
test("cursor điều khiển after", () => {
  const q = buildQuery({ cursor: "1700000000", memberEmails: ["a@b.co"] });
  assert.match(q, /after:1700000000/);
});

// Email được hạ thường + trim.
test("chuẩn hoá email (hạ thường, trim)", () => {
  const q = buildQuery({ cursor: null, memberEmails: ["  Hanh@AIV.org  "] });
  assert.match(q, /from:hanh@aiv\.org/);
});
