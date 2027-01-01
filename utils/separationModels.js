const models = Object.freeze([
  Object.freeze({ id: 'demucs', label: 'Demucs — Fast', node: 'PhotoStudioSeparateVocals' }),
  Object.freeze({ id: 'bs-roformer', label: 'BS-RoFormer — High quality', node: 'PhotoStudioSeparateVocalsBSRoformer' })
]);
function modelFor(id = 'demucs') { return models.find(model => model.id === id); }
function available(model, nodes) {
  const node = nodes?.[model.node];
  return !!node && node.output?.[0] === 'AUDIO' && node.output?.[1] === 'AUDIO' && node.input?.required?.audio?.[0] === 'AUDIO';
}
module.exports = { models, modelFor, available };
