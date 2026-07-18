import assert from "node:assert/strict";
import test from "node:test";
import { resolvePerson, type RosterPerson } from "../../src/lib/connectors/identity";

const roster: RosterPerson[] = [
  {
    id: "u-hanh",
    name: "Hạnh Mai",
    email: "hanh@aiv.org",
    aliases: ["Hạnh", "chị Hạnh", "Hanh"],
    active: true,
  },
  {
    id: "u-son",
    name: "Sơn Vũ",
    email: null,
    aliases: ["Sơn", "anh Sơn", "Son"],
    active: true,
  },
  {
    id: "u-minh",
    name: "Minh Phạm",
    email: "minh@gmail.com",
    aliases: ["Minh", "Minh TNV"],
    active: false, // đã rời tổ chức
  },
];

// Tầng 1 — email cứng.
test("khớp theo email chính xác", () => {
  const r = resolvePerson("hanh@aiv.org", "Ai đó", roster);
  assert.equal(r.userId, "u-hanh");
  assert.equal(r.method, "email");
});

test("email không phân biệt hoa thường", () => {
  const r = resolvePerson("HANH@AIV.ORG", null, roster);
  assert.equal(r.userId, "u-hanh");
});

// Tầng 2 — alias / tên (case 'giao việc mồm': nhắc tên chứ không email).
test("khớp theo alias khi không có email", () => {
  const r = resolvePerson(null, "Sơn", roster);
  assert.equal(r.userId, "u-son");
  assert.equal(r.method, "alias");
});

test("khớp theo tên đầy đủ", () => {
  const r = resolvePerson(null, "Hạnh Mai", roster);
  assert.equal(r.userId, "u-hanh");
  assert.equal(r.method, "name");
});

test("khoan dung dấu tiếng Việt (Son ~ Sơn)", () => {
  const r = resolvePerson(null, "Son", roster);
  assert.equal(r.userId, "u-son");
});

// Người đã rời tổ chức VẪN được match.
test("người inactive vẫn resolve được", () => {
  const r = resolvePerson("minh@gmail.com", null, roster);
  assert.equal(r.userId, "u-minh");
});

// Ưu tiên email hơn tên khi cả hai có.
test("email thắng tên khi cả hai cùng có", () => {
  const r = resolvePerson("minh@gmail.com", "Hạnh", roster);
  assert.equal(r.userId, "u-minh");
  assert.equal(r.method, "email");
});

// Tầng 3 — không chắc → không đoán liều.
test("không khớp được → unresolved + giữ handle thô", () => {
  const r = resolvePerson("unknown@x.com", "Người Lạ", roster);
  assert.equal(r.userId, null);
  assert.equal(r.method, "unresolved");
  assert.equal(r.rawHandle, "unknown@x.com");
});

test("unresolved dùng tên làm handle khi không có email", () => {
  const r = resolvePerson(null, "Khách Mời", roster);
  assert.equal(r.method, "unresolved");
  assert.equal(r.rawHandle, "Khách Mời");
});
