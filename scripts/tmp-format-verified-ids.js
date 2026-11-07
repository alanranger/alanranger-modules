const fs = require("fs");
const ids = require("./output/verified-ids.json");
const list = ids.map((id) => `'${id}'`).join(",");
fs.writeFileSync("scripts/output/verified-ids-sql.txt", `(${list})`);
console.log("wrote", ids.length);
