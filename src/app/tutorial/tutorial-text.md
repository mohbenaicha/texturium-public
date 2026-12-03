This file holds every word of the tutorial. Edit it freely.

How it works:
- A line "## step.id | Heading" starts a step. Do not change the step id.
- A blank line starts a new paragraph. **bold** and *italic* work.
- The "Tutorial ball" colours are made for the tour; they are not generated results.

## work.left | Left panel
The model's materials, UVs and projections live here.

## work.viewport | Viewport
Your model. Right-drag orbits, middle-drag pans, scroll zooms.

This **Tutorial ball** has flat colours made for the tour, one per camera.

## work.right | Generate panel
Describe a texture and generate it from here.

## materials.shading | Shading mode
View the lit model, or one map: albedo, normal, roughness or metal.

## materials.images | Texture images
The images in use, earlier ones and the model's originals.

## uv.view | UV
The model's UV layout. You can unwrap again here.

## projections.sets | Projections
Each generation is saved as a projection set. **Enter** one to blend it.

## generate.prompt | Prompt
Describe the texture, like *aged bronze with green patina*.

## generate.references | Reference images
Add images to steer the look.

## generate.channel | Channel
Choose what to generate.

## generate.model | Model
Pick the image model, resolution and quality.

## generate.button | Generate
Starts a run. It needs your own API key.

## generate.debug | Run log
What was sent and what came back.

## setup.open | Custom setup
Choose which views go into which images. Let's look.

## setup.tabs | Simple and Custom
**Simple** uses six fixed cameras. **Custom** uses cameras you place.

## setup.snapshots | Snapshots
One snapshot per camera. Drag one onto an image card.

## setup.presets | Presets
Ready-made arrangements. You can also save your own.

## setup.sheets | Images
Each card is one generated image holding its views.

## setup.model | Model settings per image

Every image has its own model, resolution and quality, shown on the line under its card. Hover or click that line to change them.

With **Sync settings** on, one change applies to all images.

## setup.aux | Auxiliary image
Extra views that fill what the main cameras miss.

## setup.confirm | Confirm
Keeps the setup. Nothing is generated until you press **Generate**.

## setup.custom | Custom cameras
Instead of the six fixed cameras, choose your own viewpoints, up to six.

## setup.add | Add snapshot
**Add snapshot** starts camera placement. The setup steps aside so you can see the model.

## setup.view | Frame the view
Move your view around the model: **right-drag** orbits, **middle-drag** pans, **scroll** zooms.

The snapshot takes what is inside the dashed square.

## setup.take | Take snapshots
Press **Add** or **A** to take a snapshot of the current view. Then move to the next viewpoint and add again, up to six.

The snapshots are listed above these buttons, where you can remove any of them.

## setup.keep | Confirm or Cancel
**Confirm** or **Enter** adds the listed snapshots to the setup.

**Cancel** or **Esc** discards them.

## setup.assign | Assign and confirm
Back in the setup, drag each snapshot onto an image card, then press **Confirm** at the bottom.

Nothing is generated until you press **Generate**.

## viewport.gear | Viewport settings
Lights, environment and preview look.

## viewport.tools | View tools
Reset the view and show the grid.

## viewport.mesh | Edit mesh
Hide, move or merge parts of the mesh.

## viewport.masks | Material masks
Shows the baked masks and their materials.

## project.cards | Camera projections
Each card is one camera projection: the image that camera casts onto the model.

Click a card to make it active or inactive. Rest the pointer on it to see its weight, which is where and how strongly it shows.

## project.badges | Active projections
The numbers match the cards. Click one, or press **1-6**, to make that camera projection active or inactive.

Your edits change the active ones.

## brush.mode | Brush and Layer
**Tab** switches mode. **Brush** works where you left-drag on the model.

**Layer** changes whole layers at once: hold **Ctrl** and move the mouse, with no button pressed. Right adds or equalizes, left removes or restores.

## brush.operations | Operations
**Add** (**A**) raises and **Remove** (**S**) lowers how much the active camera projections show where they overlap others.

**Equalize** (**E**) evens them out, and **Restore** (**R**) brings back the default blend.

## brush.sliders | Brush
**Size** is the brush's width, **Strength** how much a stroke changes, **Softness** how gradually it fades at the edge.

Set them with these sliders, or with the mouse, shown next.

## brush.drags | Brush by mouse
Hold a key and move the mouse, with no button pressed:

**Shift** + move left or right: size.

**Alt** + move left or right: softness.

**Alt** + move up or down: strength.

Right and up increase.

## blend.angle | Max angle
Limits how far surfaces may turn from a camera and still receive its image.

## blend.switches | View switches
**Debug view** colours each camera projection. The switches below it show the existing texture and fill gaps.

## blend.finish | Reset, Exit, Bake
**Exit** keeps your edits. **Bake** writes the texture.

## masks.set | Material masks
Generating **Metal-Roughness** produces material masks, which map materials onto the model's surface. This set projects one flat colour per material, and you blend it the same way.

Each mask is its own segment, with its own metal and roughness adjustments, coming up in a few steps.

## masks.opacity | Mask opacity
See the texture through the mask colours.

## masks.bake | Bake masks
Turns the projected colours into the project's material masks.

## masks.display | Mask display
Overlay the baked masks on the model.

## masks.swatches | Swatches
One swatch per material. Click to select.

## masks.properties | Material
Change the selected component's material, roughness and metal.

## normal.rows | Normal maps
Generated normal maps are listed here.

## normal.panel | Normal map edit
A preview of the map you are editing.

## normal.sliders | Sliders
Slope strength, sharpness and seam blending. The model updates when you let go.

## normal.finish | Reset and Close
**Close** saves your changes.

## topbar.actions | Top bar
Projects, export the project, download the model and settings.

## projects.new | New project
Start from a GLB model.

## projects.import | Import
Open a project zip.

## projects.card | Project actions
Rename, export or delete a project.

## projects.settings | Settings
Keys, models and preferences.

## settings.api-keys | API keys
Add your Gemini or OpenAI key.

## settings.env | Keys from the environment
Only in the exe and local web builds.

## settings.models | Models
Which models are offered.

## settings.viewport | Viewport
Default lights, material preview, shading and mesh options.

## settings.shortcuts | Shortcuts
Projection mode and mesh edit shortcuts.

## settings.storage | Storage
What is stored on this device.
