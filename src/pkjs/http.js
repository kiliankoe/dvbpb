import { ERR } from "./protocol";

var TIMEOUT_MS = 10000;

// the code is what reaches the watch; the message only serves debugging
function fail(message, code) {
  var e = new Error(message);
  e.code = code;
  return e;
}

function requestJson(method, url, body, cb) {
  var xhr = new XMLHttpRequest();
  xhr.open(method, url);
  xhr.timeout = TIMEOUT_MS;
  if (body)
    xhr.setRequestHeader("Content-Type", "application/json;charset=UTF-8");
  xhr.onload = function () {
    if (xhr.status < 200 || xhr.status >= 300) {
      return cb(fail("HTTP " + xhr.status, ERR.SERVER));
    }
    var json;
    try {
      json = JSON.parse(xhr.responseText);
    } catch (e) {
      return cb(fail("bad JSON from API", ERR.SERVER));
    }
    cb(null, json);
  };
  xhr.onerror = function () {
    cb(fail("network error", ERR.NETWORK));
  };
  xhr.ontimeout = function () {
    cb(fail("request timed out", ERR.TIMEOUT));
  };
  xhr.send(body || null);
}

function postJson(req, cb) {
  requestJson("POST", req.url, req.body, cb);
}

function getJson(url, cb) {
  requestJson("GET", url, null, cb);
}

export const postJson = postJson;
export const getJson = getJson;
