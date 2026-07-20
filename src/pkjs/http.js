var TIMEOUT_MS = 10000;

function requestJson(method, url, body, cb) {
  var xhr = new XMLHttpRequest();
  xhr.open(method, url);
  xhr.timeout = TIMEOUT_MS;
  if (body) xhr.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
  xhr.onload = function () {
    if (xhr.status < 200 || xhr.status >= 300) {
      return cb(new Error('HTTP ' + xhr.status));
    }
    var json;
    try {
      json = JSON.parse(xhr.responseText);
    } catch (e) {
      return cb(new Error('bad JSON from API'));
    }
    cb(null, json);
  };
  xhr.onerror = function () { cb(new Error('network error')); };
  xhr.ontimeout = function () { cb(new Error('request timed out')); };
  xhr.send(body || null);
}

function postJson(req, cb) {
  requestJson('POST', req.url, req.body, cb);
}

function getJson(url, cb) {
  requestJson('GET', url, null, cb);
}

module.exports = { postJson: postJson, getJson: getJson };
