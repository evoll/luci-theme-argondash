const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('web/bridge-sw.js', 'utf8');
const start = source.indexOf('function rewriteLuciText(');
const end = source.indexOf('async function loadStaticArchive', start);
assert.ok(start >= 0 && end > start);
const rewrite = vm.runInNewContext('(' + source.slice(start, end).trim() + ')');
for (const root of ['/__luci__/123', '/luci-theme-argondash/__luci__/abc']) {
  const cases = [
    ['<form action="/cgi-bin/luci/">', '<form action="'+root+'/cgi-bin/luci/">'],
    ["<a href='/cgi-bin/luci/admin/status/overview'>", "<a href='"+root+"/cgi-bin/luci/admin/status/overview'>"],
    ['<a href="/">', '<a href="'+root+'/">'],
    ['<script src="/luci-static/argondash/a.js">', '<script src="'+root+'/luci-static/argondash/a.js">'],
    ['fetch("/ubus")', 'fetch("'+root+'/ubus")'],
    ['<form action="http://192.168.1.1/cgi-bin/luci/">', '<form action="'+root+'/cgi-bin/luci/">']
  ];
  for (const [input, expected] of cases) {
    const actual = rewrite(input, root);
    assert.equal(actual, expected);
    assert.equal(rewrite(actual, root), actual, 'rewriting must be idempotent');
  }
}
console.log('LuCI URL rewriting tests passed.');
