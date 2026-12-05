const fs = require("fs/promises"),
  path = require("path"),
  crypto = require("crypto");
const valid = (id) => typeof id === "string" && /^[a-f0-9-]{36}$/.test(id);
function createPrivateRecords(root) {
  let writes = Promise.resolve();
  const file = (id) => {
    if (!valid(id))
      throw Object.assign(new Error("Record not found"), { status: 404 });
    return path.join(root, id + ".json");
  };
  async function get(id) {
    try {
      return JSON.parse(await fs.readFile(file(id), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }
  function save(record) {
    const target = file(record.id);
    writes = writes
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(root, { recursive: true, mode: 0o700 });
        const temp = target + "." + crypto.randomUUID() + ".tmp";
        await fs.writeFile(temp, JSON.stringify(record), {
          mode: 0o600,
          flag: "wx",
        });
        await fs.rename(temp, target);
      });
    return writes;
  }
  async function list() {
    await writes.catch(() => {});
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const names = await fs.readdir(root);
    return (
      await Promise.all(
        names
          .filter((n) => valid(n.slice(0, -5)) && n.endsWith(".json"))
          .map((n) =>
            get(n.slice(0, -5)).catch((error) => {
              if (error instanceof SyntaxError) {
                console.error("Skipping an invalid private record");
                return null;
              }
              throw error;
            }),
          ),
      )
    ).filter(Boolean);
  }
  async function remove(id) {
    await writes;
    await fs.unlink(file(id)).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
  return { get, save, list, remove };
}
module.exports = { createPrivateRecords };
