function assertOk(json) {
  var status = (json && json.Status) || {};
  if (status.Code !== "Ok") {
    throw new Error(
      "VVO " +
        (status.Code || "unknown error") +
        (status.Message ? ": " + status.Message : "")
    );
  }
}

module.exports = {
  assertOk: assertOk,
};
