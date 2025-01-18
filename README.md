# wsync-extension

A VSCode Extension to sync local files to remote by WebSocket

## Package
```shell
npm install -g vsce
npm i
vsce package
```

## Usage

Make sure [wsync server program](https://github.com/token-boy/wsync-server) is running.

- Install wsync-0.0.1.vsix

![](screenshot.png)

- Edit Workspace settings

`Ctrl + Shift + P` Preferences: Open Workspace Settings (JSON)

```json
{
	"folders": [
		{
			"name": "folder1",
			"path": "folder1"
		},
		{
			"name": "folder2",
			"path": "folder2"
		}
	],
	"settings": {
		"wsync.sites": [
			{
				"host": "your host ip",
				"port": 25582,
				"pathMap": {
					"folder1": "/root/folder1",
					"folder2": "/root/folder2"
				}
			}
		]
	}
}
```
