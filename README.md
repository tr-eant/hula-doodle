# Hula Doodle

Draw something in your browser, and a neural network guesses what it is.

**Try it:** coming soon

## What the app does

- You draw on a canvas with a mouse or a finger.
- While you draw, the app shows its best guess and its top 3 guesses with percentages.
- **Free draw** mode lets you draw anything.
- **Challenge** mode gives you 5 words, 20 seconds for each word, and a score at the end.

## How it works

1. Your lines are saved as lists of points.
2. The app scales and centers your drawing, then draws it as a white-on-black 28 x 28 picture, like the training data.
3. A small convolutional neural network (CNN) reads the picture and gives a score for each of its 20 categories.
4. The app shows the highest scores.

Everything runs in your browser with [TensorFlow.js](https://www.tensorflow.org/js). There is no server, no API key, and no framework. Your drawing is not sent anywhere.

The model was trained in Google Colab.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page |
| `style.css` | The design |
| `app.js` | Drawing, picture preparation, guessing, and Challenge mode |
| `model/model.json` | The model structure |
| `model/group1-shard1of1.bin` | The model weights |
| `model/labels.json` | The names of the 20 categories |

## Run it on your computer

You need Python. Open a terminal in the project folder and run:

```
python -m http.server 8000
```

Then open <http://localhost:8000> in your browser.

Opening `index.html` by double-clicking does not work, because browsers block loading the model from a file. On some computers the command is `python3` instead of `python`.

You also need an internet connection, because TensorFlow.js is loaded from a CDN.

## Test accuracy

[type your test accuracy]

## Known limits

- The model knows only 20 categories. It always picks one of them, even if your drawing is something else.
- It was trained on drawings from The Quick, Draw! Dataset. Drawings in a very different style may be guessed wrong.
- The guess can change while you draw, especially at the start.
- The test accuracy is measured on the dataset, not on drawings made on this page.

## Credits

- Data: [The Quick, Draw! Dataset](https://github.com/googlecreativelab/quickdraw-dataset) by Google, Inc., licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
- Neural network library: [TensorFlow.js](https://www.tensorflow.org/js).
- AI tools used: [for example: Claude Free]