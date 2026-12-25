# Restoration workflow presets

In Restore / Image Enhancement, select **Restoration preset**:

* **Flexible enhancement** remains the default, including existing saved settings without a preset.
* **Faithful restoration** uses a frozen copy of the Klein/Qwen workflow from `lotus-memories-db`, commit `893d3405d222022f98a7e42cf85e6ae920b9efdd` (`utils/comfyuiWorkflow.js`).

Both presets use the installed model files and four-step samplers. The imported workflow restores Lotus's identity guidance and empty negative conditioning instead of Photokia Creative's user negative-conditioning path. The existing app's image preparation, selected-area editing, color/output controls, preview approval, and storage remain shared. This is a workflow preset, not a replacement of the entire Lotus backend. The imported workflow is vendored as `utils/lotusComfyuiWorkflow.js` and does not depend on the other checkout at runtime.

The API field is `ai_workflow_preset` (`current` or `lotus`). It is validated server-side and retained with restoration settings, history reuse, and local presets. Switching presets requires a new preview before applying. No model downloads or database migration are required.
