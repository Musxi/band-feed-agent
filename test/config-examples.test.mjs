import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadAgentSpec } from "../agent-runner.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");
const SCHEMA_PATH = resolve(ROOT_DIR, "schema/agent.config.v1.schema.json");

function validateAgainstSchema(value, schema, path = "$") {
  if (!schema || typeof schema !== "object") return;

  if ("const" in schema) {
    assert.deepEqual(value, schema.const, `${path}: 期望常量 ${JSON.stringify(schema.const)}`);
  }

  if (Array.isArray(schema.enum)) {
    assert.ok(
      schema.enum.includes(value),
      `${path}: 值 ${JSON.stringify(value)} 不在允许枚举 ${JSON.stringify(schema.enum)} 内`,
    );
  }

  if (schema.type === "object") {
    assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), `${path}: 期望 object`);
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        assert.ok(Object.hasOwn(value, reqKey), `${path}: 缺少必填字段 "${reqKey}"`);
      }
    }
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (schema.propertyNames) {
        validateAgainstSchema(k, schema.propertyNames, `${path}.<key:${k}>`);
      }
      if (Object.hasOwn(props, k)) {
        validateAgainstSchema(v, props[k], `${path}.${k}`);
      } else if (schema.additionalProperties === false) {
        assert.fail(`${path}: 不允许存在未声明字段 "${k}"`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        validateAgainstSchema(v, schema.additionalProperties, `${path}.${k}`);
      }
    }
    return;
  }

  if (schema.type === "array") {
    assert.ok(Array.isArray(value), `${path}: 期望 array`);
    if (typeof schema.minItems === "number") {
      assert.ok(value.length >= schema.minItems, `${path}: 数组长度应 >= ${schema.minItems}`);
    }
    if (typeof schema.maxItems === "number") {
      assert.ok(value.length <= schema.maxItems, `${path}: 数组长度应 <= ${schema.maxItems}`);
    }
    if (schema.items) {
      value.forEach((item, idx) => validateAgainstSchema(item, schema.items, `${path}[${idx}]`));
    }
    return;
  }

  if (schema.type === "string") {
    assert.equal(typeof value, "string", `${path}: 期望 string`);
    if (typeof schema.minLength === "number") {
      assert.ok(value.length >= schema.minLength, `${path}: 字符串长度应 >= ${schema.minLength}`);
    }
    if (typeof schema.maxLength === "number") {
      assert.ok(value.length <= schema.maxLength, `${path}: 字符串长度应 <= ${schema.maxLength}`);
    }
    if (typeof schema.pattern === "string") {
      const rx = new RegExp(schema.pattern);
      assert.match(value, rx, `${path}: 字符串不符合正则 ${schema.pattern}`);
    }
    return;
  }

  if (schema.type === "integer" || schema.type === "number") {
    assert.equal(typeof value, "number", `${path}: 期望 ${schema.type}`);
    assert.ok(Number.isFinite(value), `${path}: 期望有限数值`);
    if (schema.type === "integer") {
      assert.ok(Number.isInteger(value), `${path}: 期望 integer`);
    }
    if (typeof schema.minimum === "number") {
      assert.ok(value >= schema.minimum, `${path}: 数值应 >= ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number") {
      assert.ok(value <= schema.maximum, `${path}: 数值应 <= ${schema.maximum}`);
    }
    return;
  }

  if (schema.type === "boolean") {
    assert.equal(typeof value, "boolean", `${path}: 期望 boolean`);
  }
}

const EXAMPLE_CONFIGS = [
  { relPath: "agent.config.example.json", expectedMode: "workflow" },
  { relPath: "examples/01-passthrough-rss.json", expectedMode: "passthrough" },
  { relPath: "examples/02-prompt-rewrite.json", expectedMode: "prompt" },
  { relPath: "examples/03-workflow-mcp-web.json", expectedMode: "workflow" },
];

test("全部配置样例严格符合 agent.config.v1.schema.json 并可被 loadAgentSpec 加载", () => {
  assert.ok(existsSync(SCHEMA_PATH), "缺少 schema/agent.config.v1.schema.json");
  const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));

  for (const entry of EXAMPLE_CONFIGS) {
    const absPath = resolve(ROOT_DIR, entry.relPath);
    assert.ok(existsSync(absPath), `缺少样例文件: ${entry.relPath}`);

    const parsed = JSON.parse(readFileSync(absPath, "utf8"));
    assert.equal(typeof parsed.$schema, "string", `${entry.relPath} 必须声明 $schema`);
    const resolvedSchema = resolve(dirname(absPath), parsed.$schema);
    assert.equal(resolvedSchema, SCHEMA_PATH, `${entry.relPath} 的 $schema 路径未指向 schema/agent.config.v1.schema.json`);

    validateAgainstSchema(parsed, schema, entry.relPath);

    const spec = loadAgentSpec(absPath);
    assert.equal(spec.mode, entry.expectedMode, `${entry.relPath} mode 不匹配`);

    const skillIds = new Set(spec.skills.map((s) => s.id));
    for (const step of spec.workflow) {
      if (step.type === "skill_call" || step.type === "mcp_tool") {
        assert.ok(
          skillIds.has(step.skillId),
          `${entry.relPath} 步骤 ${step.id} 引用的技能 ${step.skillId} 不存在于 skills`,
        );
      }
    }
  }
});
