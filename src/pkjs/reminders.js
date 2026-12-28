// Departure reminders, delivered as timeline pins. The phone can't be asked
// which pins exist, so the ones set are kept here. A departure is identified
// by its stop, trip and scheduled time; `when` is realtime and moves.

var MINUTE_MS = 60000;
var EXPIRY_MS = 60 * MINUTE_MS;
// The watch hears of a change a moment late. Sending a pin again after it has
// reminded would remind a second time, so it counts as fired a bit early.
var SYNC_MARGIN_MS = 10000;

function isFor(reminder, departure) {
  return (
    reminder.stopid === departure.stopid &&
    reminder.tripid === departure.tripid &&
    reminder.scheduled === departure.scheduled
  );
}

function remindAt(reminder) {
  return reminder.when - reminder.lead * MINUTE_MS;
}

function hasFired(reminder, now) {
  return remindAt(reminder) <= now + SYNC_MARGIN_MS;
}

function find(list, departure) {
  return (
    list.filter(function (r) {
      return isFor(r, departure);
    })[0] || null
  );
}

function remove(list, departure) {
  return list.filter(function (r) {
    return !isFor(r, departure);
  });
}

function save(list, reminder, now) {
  return remove(list, reminder)
    .filter(function (r) {
      return r.when > now - EXPIRY_MS;
    })
    .concat([reminder]);
}

function reschedule(reminder, when) {
  var moved = {};
  Object.keys(reminder).forEach(function (key) {
    moved[key] = reminder[key];
  });
  moved.when = when;
  return moved;
}

function pin(reminder, now) {
  var title = reminder.line + " " + reminder.direction;
  return {
    id: reminder.id,
    time: new Date(reminder.when).toISOString(),
    layout: {
      type: "genericPin",
      title: title,
      subtitle: reminder.stop,
      tinyIcon: "system://images/SCHEDULED_EVENT",
    },
    reminders: [
      {
        time: new Date(Math.max(remindAt(reminder), now)).toISOString(),
        layout: {
          type: "genericReminder",
          title: title,
          locationName: reminder.stop,
          tinyIcon: "system://images/NOTIFICATION_REMINDER",
        },
      },
    ],
  };
}

module.exports = {
  find: find,
  hasFired: hasFired,
  pin: pin,
  remove: remove,
  reschedule: reschedule,
  save: save,
};
