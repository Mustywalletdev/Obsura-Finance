#!/bin/bash
# Contact sheet of a clip. Usage: sheet.sh <video> <out.png> [frames per second] [columns]
ffmpeg -v error -y -i "$1" -vf "fps=${3:-0.5},scale=640:-1,tile=${4:-4}x${5:-4}" -frames:v 1 "$2"
