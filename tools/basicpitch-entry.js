import * as tf from '@tensorflow/tfjs';
import { BasicPitch, outputToNotesPoly, noteFramesToTime, addPitchBendsToNoteEvents } from '@spotify/basic-pitch';
window.BPLib = { tf, BasicPitch, outputToNotesPoly, noteFramesToTime, addPitchBendsToNoteEvents };
