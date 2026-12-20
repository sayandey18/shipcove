'use strict';
// Stand-in for lodash.isequal, which npm marks as deprecated but
// electron-updater 6 still requires (app/package.json "overrides" points it
// here). electron-updater only uses it to compare update details it read from
// latest.yml with the copy it saved next to a downloaded update. Those are
// plain JSON values, which isDeepStrictEqual compares the same way lodash did.
// Remove this folder and the override once electron-updater drops the package
// (it already has in 7.0.0 pre-releases).
const { isDeepStrictEqual } = require('node:util');

module.exports = function isEqual(value, other) {
  return isDeepStrictEqual(value, other);
};
