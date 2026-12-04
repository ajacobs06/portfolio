package textadventure.gameobjects;

import java.util.List;

/** Browser build only: lets the start-up class list the rooms. It only reads. */
public class Rooms {
    public static List<Room> of(Map map) {
        return map.map;
    }
}
