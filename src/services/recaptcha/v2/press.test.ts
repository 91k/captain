import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyPress, type PressEvidence } from './press.js';

const base: PressEvidence = {
  framePresent: true,
  errors: [],
  targetBefore: 'Select all images with bicycles Click verify once there are none left',
  targetAfter: 'Select all images with bicycles Click verify once there are none left',
  imageHashBefore: 'aaaa1111',
  imageHashAfter: 'aaaa1111'
};

test('a frame that is gone is solved', () => {
  assert.equal(classifyPress({ ...base, framePresent: false }), 'solved');
});

test('"Please try again." is a rejection', () => {
  assert.equal(classifyPress({ ...base, errors: ['Please try again.'], imageHashAfter: 'bbbb2222' }), 'rejection');
});

test('"Please select all matching images." is a rejection', () => {
  assert.equal(classifyPress({ ...base, errors: ['Please select all matching images.'] }), 'rejection');
});

test('"Please select around the object" is a rejection', () => {
  assert.equal(
    classifyPress({ ...base, errors: ['Please select around the object, or reload if there are none.'] }),
    'rejection'
  );
});

test('the blocked wording is not read as a rejection', () => {
  assert.equal(classifyPress({ ...base, errors: ['Please try again later.'] }), 'unknown');
});

test('more images with the same target and the same payload is a continuation', () => {
  assert.equal(classifyPress({ ...base, errors: ['Please also check the new images.'] }), 'continuation');
});

test('a continuation survives whitespace differences in the target', () => {
  const evidence: PressEvidence = {
    ...base,
    errors: ['Please also check the new images.'],
    targetAfter: '  Select all images with bicycles   Click verify once there are none left '
  };
  assert.equal(classifyPress(evidence), 'continuation');
});

test('more images with a changed target is a rejection', () => {
  const evidence: PressEvidence = {
    ...base,
    errors: ['Please also check the new images.'],
    targetAfter: 'Select all images with crosswalks'
  };
  assert.equal(classifyPress(evidence), 'rejection');
});

test('more images with a changed payload is a rejection', () => {
  const evidence: PressEvidence = {
    ...base,
    errors: ['Please also check the new images.'],
    imageHashAfter: 'bbbb2222'
  };
  assert.equal(classifyPress(evidence), 'rejection');
});

test('more images with no payload hash before the press is a rejection', () => {
  const evidence: PressEvidence = {
    ...base,
    errors: ['Please also check the new images.'],
    imageHashBefore: null,
    imageHashAfter: null
  };
  assert.equal(classifyPress(evidence), 'rejection');
});

test('no error and a changed payload is a sequence advance', () => {
  assert.equal(classifyPress({ ...base, imageHashAfter: 'bbbb2222' }), 'sequence-advance');
});

test('no error and an unchanged payload is unknown', () => {
  assert.equal(classifyPress(base), 'unknown');
});

test('an unrecognised visible message is unknown', () => {
  assert.equal(classifyPress({ ...base, errors: ['Something new from the widget'] }), 'unknown');
});
