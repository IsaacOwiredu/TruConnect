const scoreNames = ['quality', 'punctuality', 'communication', 'professionalism'];
const { body } = require('express-validator');

function scoreValidation() {
  return scoreNames.map((name) => body('scores.' + name).isInt({ min: 1, max: 5 }).toInt());
}

function averageScore(scores) {
  return Math.round(scoreNames.reduce((sum, name) => sum + Number(scores[name]), 0) / scoreNames.length * 100) / 100;
}

function scoreValues(scores) {
  return Object.fromEntries(scoreNames.map((name) => [name, Number(scores[name])]));
}

module.exports = { averageScore, scoreNames, scoreValidation, scoreValues };
