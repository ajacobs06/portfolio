package textadventure;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.io.UnsupportedEncodingException;
import java.util.List;

import textadventure.gameobjects.Equipment;
import textadventure.gameobjects.GameObject;
import textadventure.gameobjects.GameState;
import textadventure.gameobjects.Room;
import textadventure.gameobjects.Rooms;
import textadventure.web.Page;

/**
 * Browser start-up. It sits in the game's package so it can read Game.gameState, and it only reads.
 */
public class WebMain {
    private static String lastPrinted = "";

    public static void main(String[] args) throws Exception {
        System.setOut(new PrintStream(new OutputStream() {
            private final ByteArrayOutputStream buffer = new ByteArrayOutputStream();

            @Override public void write(int b) {
                buffer.write(b);
                if (b == '\n') flush();
            }

            @Override public void flush() {
                if (buffer.size() == 0) return;
                try { lastPrinted = buffer.toString("UTF-8"); }
                catch (UnsupportedEncodingException e) { throw new RuntimeException(e); }
                buffer.reset();
                Page.write(lastPrinted);
            }
        }, true, "UTF-8"));
        // The game reads this file as soon as the Game class is first touched, so write it first.
        new File("data").mkdirs();
        try (OutputStream file = new FileOutputStream("data/game.txt")) {
            file.write(args[0].getBytes("UTF-8"));
        } catch (IOException e) {
            Page.crash(String.valueOf(e));
            return;
        }
        Page.state = WebMain::describe;
        try {
            Game.main(new String[0]);
            Page.over();
        } catch (Throwable e) {
            Page.crash(String.valueOf(e));
        }
    }

    private static String describe() {
        GameState game = Game.gameState;
        String ask = lastPrinted.contains("balance of both") ? "class"
                : lastPrinted.contains("respective attacks") ? "attack" : "command";
        StringBuilder out = new StringBuilder("{\"ask\":\"").append(ask)
                .append("\",\"room\":\"").append(game.getMap().getCurrentRoom().getId())
                .append("\",\"inv\":").append(ids(game.getPlayer().getInventory()))
                .append(",\"equip\":").append(ids(game.getPlayer().getEquipment()))
                .append(",\"rooms\":{");
        String separator = "";
        for (Room room : Rooms.of(game.getMap())) {
            out.append(separator).append('"').append(room.getId()).append("\":{\"items\":").append(ids(room.getItems()))
                    .append(",\"equip\":").append(ids(room.getEquipments()))
                    .append(",\"exits\":").append(ids(room.getExits())).append('}');
            separator = ",";
        }
        return out.append("},\"spent\":").append(buttonSpent(game)).append('}').toString();
    }

    /** The ring's start button works once, even if there was no bot to fight with. */
    private static boolean buttonSpent(GameState game) {
        boolean spent = used(game.getPlayer().getEquipment());
        for (Room room : Rooms.of(game.getMap())) spent |= used(room.getEquipments());
        return spent;
    }

    private static boolean used(List<Equipment> equipment) {
        for (Equipment e : equipment) {
            if (e.getId().equals("sf") && e.getUseInformation().isUsed()) return true;
        }
        return false;
    }

    /** The ids of the objects a player can see. Ids are short plain words, so need no escaping. */
    private static String ids(List<? extends GameObject> objects) {
        StringBuilder out = new StringBuilder("[");
        for (GameObject object : objects) {
            if (object.getHidden()) continue;
            if (out.length() > 1) out.append(',');
            out.append('"').append(object.getId()).append('"');
        }
        return out.append(']').toString();
    }
}
