import React from "react";
import { Image, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Camera, ChevronRight, ImagePlus } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { appAlert } from "@/src/components/ui/AppAlert";
import { colors, spacing } from "@/src/components/ui/kit";
import { imageDataUri } from "@/src/models/robotModels";
import { styles } from "./screenStyles";

/** The card at the top of a program editor: name, description, cover picture, then the page's own rows. */
export function ProgramMetaCard({ name, onName, namePlaceholder, description, onDescription, image, onImage, children }: {
  name: string;
  onName: (v: string) => void;
  namePlaceholder: string;
  description: string;
  onDescription: (v: string) => void;
  /** The newly picked cover picture (base64). */
  image?: string | null;
  /** Leave out for programs that have no picture. */
  onImage?: (base64: string) => void;
  /** `MetaRow`s. */
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.metaCard}>
      <TextInput style={styles.nameInput} value={name} onChangeText={onName}
        placeholder={namePlaceholder} placeholderTextColor={colors.textFaint} returnKeyType="next" />
      <View style={styles.metaSep} />
      <TextInput style={styles.descInput} value={description} onChangeText={onDescription}
        placeholder="Description (optional)" placeholderTextColor={colors.textFaint} returnKeyType="done" />
      {onImage && (
        <>
          <View style={styles.metaSep} />
          <View style={styles.imageRow}>
            <View style={styles.imagePreviewWrap}>
              {image ? <Image source={{ uri: imageDataUri(image)! }} style={styles.imagePreview} /> : (
                <View style={styles.imagePreviewPlaceholder}><ImagePlus size={22} color={colors.borderStrong} /></View>
              )}
            </View>
            <View style={styles.imageActions}>
              <TouchableOpacity style={styles.imageBtn} onPress={() => { void pickCoverImage("camera", onImage); }} activeOpacity={0.75}>
                <Camera size={15} color={colors.accent} />
                <Text style={styles.imageBtnText}>Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.imageBtn} onPress={() => { void pickCoverImage("library", onImage); }} activeOpacity={0.75}>
                <ImagePlus size={15} color={colors.accent} />
                <Text style={styles.imageBtnText}>Photo Library</Text>
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}
      {children}
    </View>
  );
}

/** One tappable line of the card: icon, label, what it is set to. */
export function MetaRow({ icon: Icon, label, value, valueTone = "muted", onPress, trailing }: {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  label: string;
  value?: string;
  valueTone?: "muted" | "accent" | "danger";
  onPress: () => void;
  trailing?: React.ReactNode;
}) {
  const tone = valueTone === "accent" ? colors.accent : valueTone === "danger" ? colors.danger : colors.textFaint;
  return (
    <>
      <View style={styles.metaSep} />
      <TouchableOpacity style={styles.metaRow} onPress={onPress} activeOpacity={0.7}
        accessibilityRole="button" accessibilityLabel={value ? `${label}: ${value}` : label}>
        <Icon size={16} color={colors.textMuted} />
        <Text style={styles.metaRowLabel}>{label}</Text>
        {!!value && <Text style={[styles.metaRowValue, { color: tone }]} numberOfLines={1}>{value}</Text>}
        {trailing}
        <ChevronRight size={15} color={colors.textFaint} />
      </TouchableOpacity>
    </>
  );
}

async function pickCoverImage(from: "camera" | "library", onPicked: (base64: string) => void) {
  const camera = from === "camera";
  const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    appAlert("Permission needed", camera ? "Camera access is required to take a photo." : "Photo library access is required.");
    return;
  }
  const options = { allowsEditing: true, aspect: [1, 1] as [number, number], quality: 1 };
  const result = camera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync({ ...options, mediaTypes: "images" });
  if (!result.canceled) onPicked(await squareJpeg(result.assets[0].uri));
}

/** Cropped to a square from the centre and shrunk to what a program card shows. */
async function squareJpeg(uri: string): Promise<string> {
  const { width, height } = await ImageManipulator.manipulateAsync(uri, [], { base64: false });
  const side = Math.min(width, height);
  const result = await ImageManipulator.manipulateAsync(uri, [
    { crop: { originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side } },
    { resize: { width: 400, height: 400 } },
  ], { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG, base64: true });
  return result.base64!;
}
