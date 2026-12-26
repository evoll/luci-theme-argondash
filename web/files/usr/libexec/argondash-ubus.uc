// JSON-RPC endpoint for the isolated demo guest. Keep session ACL checks in rpcd.
'use strict';
const fs = require('fs');
const ubus = require('ubus');
const conn = ubus.connect();
function reply(req) {
  let id = req ? req.id : null;
  function error(code, message) {
    return { jsonrpc: '2.0', id, error: { code, message } };
  }
  if (conn && req && req.jsonrpc === '2.0' && req.method === 'list') {
    try { return { jsonrpc: '2.0', id, result: conn.list() }; }
    catch (e) { return error(-32603, 'Internal error'); }
  }
  if (!conn || !req || req.jsonrpc !== '2.0' || req.method !== 'call' ||
      type(req.params) !== 'array' || length(req.params) !== 4)
    return error(-32600, 'Invalid Request');
  let sid = req.params[0], object = req.params[1], method = req.params[2], args = req.params[3];
  if (type(sid) !== 'string' || type(object) !== 'string' ||
      type(method) !== 'string' || type(args) !== 'object')
    return error(-32602, 'Invalid params');
  try {
    let login = object === 'session' && method === 'login';
    if (!login) {
      let access = conn.call('session', 'access', {
        ubus_rpc_session: sid, scope: 'ubus', object: object, 'function': method
      });
      if (!access || !access.access)
        return { jsonrpc: '2.0', id, result: [6] };
      args.ubus_rpc_session = sid;
    }
    // The dashboard enumerates this public, immutable widget directory.
    // Use the native builder's listing after checking the ubus session ACL.
    if (object === 'file' && method === 'list' &&
        args.path === '/www/luci-static/resources/view/dashboard/include') {
      let cached = fs.readfile('/tmp/argondash-webbridge/dashboard-includes.json');
      if (cached) {
        try { return { jsonrpc: '2.0', id, result: [0, json(cached)] }; }
        catch (e) {}
      }
    }
    // Feature discovery shells out to package managers and wireless tools.
    // The snapshot builder records this guest's result before emulation.
    if (object === 'luci' && method === 'getFeatures') {
      let cached = fs.readfile('/tmp/argondash-webbridge/features.json');
      if (cached) {
        try { return { jsonrpc: '2.0', id, result: [0, json(cached)] }; }
        catch (e) {}
      }
    }
    let result = conn.call(object, method, args);
    if (result === null)
      return { jsonrpc: '2.0', id, result: [4] };
    return { jsonrpc: '2.0', id, result: [0, result] };
  } catch (e) {
    return error(-32603, 'Internal error');
  }
}
try {
  let request = json(fs.readfile(ARGV[0] || '/tmp/argondash-webbridge/request-body'));
  let response = type(request) === 'array' ? map(request, reply) : reply(request);
  print(sprintf('%J', response));
} catch (e) {
  print('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}');
}
